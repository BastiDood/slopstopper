import { type Context, defineRule, type ESTree, type SourceCode } from '@oxlint/plugins';

import { moduleExportName } from '#ast/names.ts';
import { isSvelteComponent } from '#ast/svelte.ts';

import { isPhased, requestKey } from './evaluation.ts';
import { type ImportedName, importedNames, sourceName } from './names.ts';
import {
	directStatement,
	exportLocally,
	passDirectly,
	plainStatement,
	type RepeatedSource,
	type RepeatedSources,
	type Rewrite,
} from './rewrite.ts';

interface Report {
	readonly node: ESTree.Node;
	readonly messageId: 'passedAlong' | 'repeatedSource';
	readonly name: string;
	readonly statement: string;
	readonly rewrite: Rewrite | null;
}

/**
 * Reports an imported name that the file only exports, in favor of `export ... from`, and an `export ... from` of a name
 * that the file also imports and uses, in favor of a plain `export`.
 */
export const CONSISTENT_RE_EXPORTS = defineRule({
	meta: {
		type: 'suggestion',
		fixable: 'code',
		hasSuggestions: true,
		docs: {
			description:
				'Re-export a name with `export ... from`, or with a plain `export` when the file also uses it.',
		},
		messages: {
			passedAlong:
				'This file imports `{{name}}` only to export it. Write `{{statement}}` instead.',
			repeatedSource:
				'This file already imports and uses `{{name}}`. Write `{{statement}}` instead of repeating the source.',
			rewrite:
				'Write `{{statement}}`, and move any comment about `{{name}}` with it. Suppress this diagnostic instead if the program relies on when the module is evaluated, on an export that keeps its first value, or on an export that carries only a type.',
		},
		schema: [],
	},
	create(context) {
		return {
			Program({ body }) {
				const { sourceCode, filename } = context;
				const seesEveryUse = !hasTemplate(filename);
				const names = new Map<string, ImportedName[]>();
				const reports: Report[] = [];
				for (const statement of body) {
					if (statement.type !== 'ImportDeclaration' || isPhased(statement)) continue;

					const imported = importedNames(sourceCode, statement);

					if (seesEveryUse) reports.push(...passedAlong(sourceCode, statement, imported));

					const key = requestKey(statement.source, statement.attributes);
					const known = names.get(key);
					if (typeof known === 'undefined') names.set(key, imported);
					else known.push(...imported);
				}

				if (names.size === 0) return;

				for (const statement of body) {
					if (statement.type !== 'ExportNamedDeclaration') continue;

					const { source, attributes } = statement;
					if (source === null) continue;

					const imported = names.get(requestKey(source, attributes));
					if (typeof imported === 'undefined') continue;

					const repeated = repeatedSources(statement, imported);
					if (repeated.length > 0) {
						const sources = { declaration: statement, source, repeated };
						reports.push(...sourceRepeated(sourceCode, sources));
					}
				}

				reportAll(context, reports);
			},
		};
	},
});

/**
 * Whether a file is a component. Oxlint lints each script of a component alone, so the rule cannot see that the template
 * or another script uses an imported name.
 */
function hasTemplate(filename: string) {
	return isSvelteComponent(filename) || filename.endsWith('.astro') || filename.endsWith('.vue');
}

/** The names of an import that the file only exports. */
function* passedAlong(
	sourceCode: SourceCode,
	declaration: ESTree.ImportDeclaration,
	imported: readonly ImportedName[],
) {
	const passed = imported.filter(({ exports, used }) => !used && exports.length > 0);
	const live = passed.filter(name => !hasSnapshot(name));
	// One rewrite moves every name that it can, so that their exports stay in one statement.
	const shared = live.length === 0 ? null : passDirectly(sourceCode, declaration, live);
	for (const name of passed) {
		const [first] = name.exports;
		if (typeof first === 'undefined') continue;

		yield {
			node: first.node,
			messageId: 'passedAlong',
			name: name.specifier.local.name,
			statement: directStatement(sourceCode, name, first),
			rewrite: hasSnapshot(name) ? passDirectly(sourceCode, declaration, [name]) : shared,
		} satisfies Report;
	}
}

function hasSnapshot({ exports }: ImportedName) {
	return exports.some(({ node }) => node.type !== 'ExportSpecifier');
}

/** The specifiers whose source name the file also imports and uses. */
function repeatedSources(
	{ specifiers }: ESTree.ExportNamedDeclaration,
	names: readonly ImportedName[],
) {
	const repeated: RepeatedSource[] = [];
	for (const specifier of specifiers) {
		const source = moduleExportName(specifier.local);
		const imported = names.find(
			({ used, specifier }) => used && sourceName(specifier) === source,
		);
		if (typeof imported !== 'undefined') repeated.push({ specifier, imported });
	}
	return repeated;
}

/** The names of one `export ... from` that the file also imports and uses. */
function* sourceRepeated(sourceCode: SourceCode, sources: RepeatedSources) {
	const rewrite = exportLocally(sourceCode, sources);
	for (const entry of sources.repeated) {
		const { specifier, imported } = entry;
		yield {
			node: specifier,
			messageId: 'repeatedSource',
			name: imported.specifier.local.name,
			statement: plainStatement(sourceCode, entry),
			rewrite,
		} satisfies Report;
	}
}

/**
 * Reports names with a fix where the rewrite is safe. Two safe rewrites for one module can each rely on a request that
 * the other removes, so only the first safe rewrite of a module becomes a fix.
 */
function reportAll(context: Context, reports: readonly Report[]) {
	const fixed = new Map<string, Rewrite>();
	for (const { node, messageId, name, statement, rewrite } of reports) {
		const data = { name, statement };

		if (rewrite === null) {
			context.report({ node, messageId, data });
			continue;
		}

		const { key, safe, fixes } = rewrite;
		if (safe && !fixed.has(key)) fixed.set(key, rewrite);
		if (fixed.get(key) === rewrite) {
			context.report({ node, messageId, data, fix: () => fixes });
		} else {
			context.report({
				node,
				messageId,
				data,
				suggest: [{ messageId: 'rewrite', data, fix: () => fixes }],
			});
		}
	}
}
