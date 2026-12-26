import type { ESTree, Fix, Range, SourceCode } from '@oxlint/plugins';

import { assertNotNull } from '#assert.ts';
import { indentation } from '#ast/layout.ts';
import { dropsComment, extentRange } from '#ast/ranges.ts';
import { canContinueExpression } from '#ast/semicolons.ts';

import {
	type Evaluation,
	importEvaluation,
	keepsEvaluationOrder,
	requestKey,
} from './evaluation.ts';
import { exportsType, type ImportedName, importsType, type LocalExport } from './names.ts';

export interface Rewrite {
	/** Identifies the module that the rewritten statements request (see `requestKey`). */
	readonly key: string;
	readonly fixes: Fix[];
	/** Whether the rewrite provably keeps the behavior of the file. */
	readonly safe: boolean;
}

/** An `export { x } from` whose name the file also imports from the same source. */
export interface RepeatedSource {
	readonly specifier: ESTree.ExportSpecifier;
	readonly imported: ImportedName;
}

/** The repeated names of one `export ... from` declaration, which are never empty. */
export interface RepeatedSources {
	readonly declaration: ESTree.ExportNamedDeclaration;
	readonly source: ESTree.StringLiteral;
	readonly repeated: readonly RepeatedSource[];
}

/** A specifier in the text of a rewritten declaration. */
interface SpecifierText {
	readonly text: string;
	readonly type: boolean;
}

interface ImportText extends SpecifierText {
	/** Whether the specifier belongs in the braces, unlike a default or namespace import. */
	readonly named: boolean;
}

/** The `export ... from` that replaces an import and an export of one name. */
export function directStatement(sourceCode: SourceCode, name: ImportedName, local: LocalExport) {
	const { declaration } = name;
	return exportStatement(
		[directSpecifier(sourceCode, name, local)],
		sourceClause(sourceCode, declaration, declaration.source),
	);
}

/** The plain `export` that replaces an `export ... from` of an imported name. */
export function plainStatement(sourceCode: SourceCode, repeated: RepeatedSource) {
	return exportStatement([plainSpecifier(sourceCode, repeated)], '');
}

/**
 * Replaces the import and the exports of names from one declaration with `export ... from`. Returns `null` when that
 * would drop a comment.
 */
export function passDirectly(
	sourceCode: SourceCode,
	declaration: ESTree.ImportDeclaration,
	names: readonly ImportedName[],
) {
	const passed = new Set<ESTree.ImportDeclarationSpecifier>();
	const moved = new Map<LocalExport['node'], SpecifierText>();
	for (const name of names) {
		passed.add(name.specifier);
		for (const local of name.exports) {
			moved.set(local.node, directSpecifier(sourceCode, name, local));
		}
	}

	const kept = declaration.specifiers.filter(specifier => !passed.has(specifier));
	const edits = new Edits(sourceCode);
	if (kept.length === 0) {
		edits.remove(declaration);
	} else {
		const texts = kept.map(node =>
			importSpecifier(sourceCode, node, importsType(declaration, node)),
		);
		const text = importStatement(sourceCode, declaration, texts);
		const evaluation = isTypeOnly(texts)
			? 'never'
			: importEvaluation(sourceCode, declaration, kept);
		edits.split(declaration, text, evaluation);
	}

	const { source, attributes } = declaration;
	const clause = sourceClause(sourceCode, declaration, source);
	const statements = new Set<ESTree.ExportNamedDeclaration>();
	for (const [node, specifier] of moved) {
		if (node.type !== 'ExportSpecifier') {
			// A snapshot keeps the value from when it runs. A direct export always reads the current value.
			edits.markUnsafe();
			edits.replace(
				node,
				exportStatement([specifier], clause),
				specifier.type ? 'never' : 'always',
			);
		} else if (node.parent.type === 'ExportNamedDeclaration') {
			statements.add(node.parent);
		}
	}

	for (const statement of statements) {
		const specifiers = partition(sourceCode, statement, moved);
		editExport(sourceCode, edits, {
			statement,
			...specifiers,
			keptSource: '',
			takenSource: clause,
			evaluation: isTypeOnly(specifiers.taken) ? 'never' : 'always',
		});
	}
	return edits.finish(requestKey(source, attributes));
}

function directSpecifier(
	sourceCode: SourceCode,
	{ specifier, declaration }: ImportedName,
	{ node, exported }: LocalExport,
) {
	const source =
		specifier.type === 'ImportSpecifier' ? sourceCode.getText(specifier.imported) : 'default';
	const type = importsType(declaration, specifier) || exportsType(node);
	return { text: renamed(source, exported), type } satisfies SpecifierText;
}

/**
 * Replaces the given specifiers of an `export ... from` with a plain `export` of the names that the file imports.
 * Returns `null` when that would drop a comment.
 */
export function exportLocally(
	sourceCode: SourceCode,
	{ declaration: statement, source, repeated }: RepeatedSources,
) {
	const moved = new Map<LocalExport['node'], SpecifierText>();
	const edits = new Edits(sourceCode);
	const values = new Set<ESTree.ImportDeclarationSpecifier>();
	const declarations = new Set<ESTree.ImportDeclaration>();
	for (const entry of repeated) {
		const { specifier, imported } = entry;
		moved.set(specifier, plainSpecifier(sourceCode, entry));
		if (exportsType(specifier)) continue;

		const { declaration, exports } = imported;
		values.add(imported.specifier);
		declarations.add(declaration);
		// The upgrade to a value import would also turn every other export of the name into a value.
		if (
			importsType(declaration, imported.specifier) &&
			!exports.every(({ node }) => exportsType(node))
		) {
			edits.markUnsafe();
		}
	}

	for (const declaration of declarations) {
		if (
			!declaration.specifiers.some(node => values.has(node) && importsType(declaration, node))
		) {
			// The new export uses the import as a value.
			edits.evaluate(declaration, 'always');
			continue;
		}

		// A type import cannot export a value, so the name becomes a value import.
		const texts = declaration.specifiers.map(node =>
			importSpecifier(sourceCode, node, !values.has(node) && importsType(declaration, node)),
		);
		const text = importStatement(sourceCode, declaration, texts);
		edits.replace(declaration, text, 'always');
	}

	const specifiers = partition(sourceCode, statement, moved);
	editExport(sourceCode, edits, {
		statement,
		...specifiers,
		keptSource: sourceClause(sourceCode, statement, source),
		takenSource: '',
		evaluation: isTypeOnly(specifiers.kept) ? 'never' : 'always',
	});
	return edits.finish(requestKey(source, statement.attributes));
}

function plainSpecifier(sourceCode: SourceCode, { specifier, imported }: RepeatedSource) {
	const { name } = imported.specifier.local;
	return {
		text: renamed(name, sourceCode.getText(specifier.exported)),
		type: exportsType(specifier),
	} satisfies SpecifierText;
}

function importSpecifier(
	sourceCode: SourceCode,
	specifier: ESTree.ImportDeclarationSpecifier,
	type: boolean,
): ImportText {
	const { local } = specifier;

	if (specifier.type !== 'ImportSpecifier') {
		return { text: sourceCode.getText(specifier), type, named: false };
	}

	const text = renamed(sourceCode.getText(specifier.imported), local.name);
	return { text, type, named: true };
}

function importStatement(
	sourceCode: SourceCode,
	declaration: ESTree.ImportDeclaration,
	specifiers: readonly ImportText[],
) {
	const clauses: string[] = [];
	const named: ImportText[] = [];
	for (const specifier of specifiers) {
		if (specifier.named) named.push(specifier);
		else clauses.push(specifier.text);
	}

	const typeOnly = isTypeOnly(specifiers);

	if (named.length > 0) clauses.push(specifierList(named, typeOnly));
	return `import ${typeOnly ? 'type ' : ''}${clauses.join(', ')}${sourceClause(sourceCode, declaration, declaration.source)};`;
}

interface ExportSplit {
	readonly statement: ESTree.ExportNamedDeclaration;
	readonly kept: readonly SpecifierText[];
	readonly keptSource: string;
	readonly taken: readonly SpecifierText[];
	readonly takenSource: string;
	readonly evaluation: Evaluation;
}

/** Writes the kept and the taken specifiers as separate statements, or as one when the rewrite takes them all. */
function editExport(
	sourceCode: SourceCode,
	edits: Edits,
	{ statement, kept, keptSource, taken, takenSource, evaluation }: ExportSplit,
) {
	const text = exportStatement(taken, takenSource);

	if (kept.length === 0) {
		edits.replace(statement, text, evaluation);
		return;
	}

	const newline = sourceCode.text.includes('\r\n') ? '\r\n' : '\n';
	const separator = newline + indentation(sourceCode, statement);
	edits.split(statement, exportStatement(kept, keptSource) + separator + text, evaluation);
}

/** The specifiers of an export declaration that a rewrite keeps and takes, with their new text. */
function partition(
	sourceCode: SourceCode,
	{ specifiers }: ESTree.ExportNamedDeclaration,
	moved: ReadonlyMap<LocalExport['node'], SpecifierText>,
) {
	const kept: SpecifierText[] = [];
	const taken: SpecifierText[] = [];
	for (const specifier of specifiers) {
		const text = moved.get(specifier);
		if (typeof text === 'undefined') {
			const { local, exported } = specifier;
			kept.push({
				text: renamed(sourceCode.getText(local), sourceCode.getText(exported)),
				type: exportsType(specifier),
			});
		} else {
			taken.push(text);
		}
	}
	return { kept, taken };
}

function renamed(from: string, to: string) {
	return from === to ? to : `${from} as ${to}`;
}

function exportStatement(specifiers: readonly SpecifierText[], source: string) {
	const typeOnly = isTypeOnly(specifiers);
	return `export ${typeOnly ? 'type ' : ''}${specifierList(specifiers, typeOnly)}${source};`;
}

/** The braces around specifiers. A declaration of only types carries one leading `type` instead of one per name. */
function specifierList(specifiers: readonly SpecifierText[], typeOnly: boolean) {
	const texts = specifiers.map(({ text, type }) => (type && !typeOnly ? `type ${text}` : text));
	return `{ ${texts.join(', ')} }`;
}

/** The text of a declaration from its `from` keyword to its import attributes, with a leading space. */
function sourceClause(
	sourceCode: SourceCode,
	declaration: ESTree.Node,
	source: ESTree.StringLiteral,
) {
	const { text } = sourceCode;
	const {
		range: [start],
	} = assertNotNull(sourceCode.getTokenBefore(source));
	const {
		value,
		range: [lastStart, lastEnd],
	} = assertNotNull(sourceCode.getLastToken(declaration));
	return ` ${text.slice(start, value === ';' ? lastStart : lastEnd).trimEnd()}`;
}

function isTypeOnly(specifiers: readonly SpecifierText[]) {
	return specifiers.every(({ type }) => type);
}

/** The fixes of one rewrite and the module evaluation that they leave. */
class Edits {
	readonly #sourceCode: SourceCode;
	readonly #fixes: Fix[] = [];
	readonly #evaluations = new Map<ESTree.Node, Evaluation>();
	#dropsComment = false;
	#safe = true;

	constructor(sourceCode: SourceCode) {
		this.#sourceCode = sourceCode;
	}

	/** Replaces a statement whose names move to another one. A comment that describes a moved name stays behind. */
	split(statement: ESTree.Node, text: string, evaluation: Evaluation) {
		if (this.#hasAttachedComment(statement)) this.markUnsafe();
		this.replace(statement, text, evaluation);
	}

	/** Records that the rewrite can change behavior. */
	markUnsafe() {
		this.#safe = false;
	}

	/** Removes a statement and its line break. A comment that belongs to it would then describe its neighbor. */
	remove(statement: ESTree.Node) {
		this.#dropsComment ||= this.#hasAttachedComment(statement);
		if (this.#separatesNeighbors(statement)) {
			this.replace(statement, ';', 'never');
			return;
		}

		const { text } = this.#sourceCode;
		const [start, end] = statement.range;
		let lineEnd = end;
		if (text.startsWith('\r', lineEnd)) ++lineEnd;
		if (text.startsWith('\n', lineEnd)) ++lineEnd;

		const range: Range = [start, lineEnd];
		this.#dropsComment ||= dropsComment(this.#sourceCode, { range, kept: [] });
		this.#fixes.push({ range, text: '' });
		this.evaluate(statement, 'never');
	}

	#hasAttachedComment(statement: ESTree.Node) {
		const extent = extentRange(this.#sourceCode, { first: statement, last: statement });
		if (extent === null) return true;

		const [extentStart, extentEnd] = extent;
		const [start, end] = statement.range;
		return extentStart !== start || extentEnd !== end;
	}

	/** Whether the statement before a removed one lacks a semicolon and would continue into the statement after it. */
	#separatesNeighbors(statement: ESTree.Node) {
		const previous = this.#sourceCode.getTokenBefore(statement);
		const next = this.#sourceCode.getTokenAfter(statement);
		return (
			previous !== null &&
			previous.value !== ';' &&
			next !== null &&
			canContinueExpression(next)
		);
	}

	replace(statement: ESTree.Node, text: string, evaluation: Evaluation) {
		const { range } = statement;
		this.#dropsComment ||= dropsComment(this.#sourceCode, { range, kept: [] });
		this.#fixes.push({ range, text });
		this.evaluate(statement, evaluation);
	}

	/** Records that a statement evaluates its module differently although its text stays. */
	evaluate(statement: ESTree.Node, evaluation: Evaluation) {
		this.#evaluations.set(statement, evaluation);
	}

	/** The whole rewrite, or `null` when an edit drops a comment. */
	finish(key: string) {
		return this.#dropsComment
			? null
			: ({
					key,
					fixes: this.#fixes,
					safe:
						this.#safe &&
						keepsEvaluationOrder(this.#sourceCode, key, this.#evaluations),
				} satisfies Rewrite);
	}
}
