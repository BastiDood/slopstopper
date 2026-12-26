import type { ESTree, Reference, SourceCode } from '@oxlint/plugins';

import { declaredVariable, isValueUse } from '#ast/bindings.ts';
import { moduleExportName } from '#ast/names.ts';

/**
 * Whether a statement evaluates the module that it names. TypeScript erases a request for names that are only types,
 * unless `verbatimModuleSyntax` is on, so such a request `may` evaluate the module.
 */
export type Evaluation = 'never' | 'may' | 'always';

interface ModuleRequest {
	/** Identifies the module (see `requestKey`), or `null` for `import x = require()`. */
	readonly key: string | null;
	readonly evaluation: Evaluation;
}

/**
 * Whether the module that `key` identifies still evaluates at the same point relative to every other module after an
 * edit. `edited` holds the new evaluation of each statement that the edit changes. Modules evaluate in the order of
 * their first requests, so only a request for another module between the old and the new first request matters.
 */
export function keepsEvaluationOrder(
	sourceCode: SourceCode,
	key: string,
	edited: ReadonlyMap<ESTree.Node, Evaluation>,
) {
	const before: Evaluation[] = [];
	const after: Evaluation[] = [];
	const others: number[] = [];
	for (const [index, statement] of sourceCode.ast.body.entries()) {
		const request = moduleRequest(sourceCode, statement);
		let evaluation: Evaluation = 'never';
		if (request?.key === key) ({ evaluation } = request);
		else if (request !== null && request.evaluation !== 'never') others.push(index);

		before.push(evaluation);
		after.push(edited.get(statement) ?? evaluation);
	}

	const old = firstEvaluation(before);
	const next = firstEvaluation(after);
	if (old === null || next === null) return old === next;

	// Fixes for several modules can apply together. One that moves a request in between overlaps this one, so a linter
	// defers it to its next pass.
	const start = Math.min(old.earliest, next.earliest);
	const end = Math.max(old.latest, next.latest);
	return !others.some(index => start < index && index < end);
}

/** The statements between which a module first evaluates, or `null` when none evaluates it. */
function firstEvaluation(evaluations: readonly Evaluation[]) {
	const earliest = evaluations.findIndex(evaluation => evaluation !== 'never');
	if (earliest === -1) return null;

	const settled = evaluations.indexOf('always');
	return { earliest, latest: settled === -1 ? evaluations.lastIndexOf('may') : settled };
}

/** The module that a statement requests and how it evaluates that module, or `null` when it requests none. */
function moduleRequest(sourceCode: SourceCode, statement: ESTree.Program['body'][number]) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these statements request a module.
	switch (statement.type) {
		case 'ImportDeclaration':
			return {
				key: requestKey(statement.source, statement.attributes),
				evaluation: importEvaluation(sourceCode, statement, statement.specifiers),
			};
		case 'ExportAllDeclaration':
			return {
				key: requestKey(statement.source, statement.attributes),
				evaluation: statement.exportKind === 'type' ? 'never' : 'always',
			} satisfies ModuleRequest;
		case 'ExportNamedDeclaration': {
			const { source, attributes } = statement;
			return source === null
				? null
				: { key: requestKey(source, attributes), evaluation: exportEvaluation(statement) };
		}
		case 'TSImportEqualsDeclaration':
			return { key: null, evaluation: 'may' } satisfies ModuleRequest;
		default:
			return null;
	}
}

/**
 * Identifies a module by its source and its import attributes, which parsers omit for older language versions. Each part
 * carries its length, so that no two modules share a key.
 */
export function requestKey(
	{ value }: ESTree.StringLiteral,
	attributes: readonly ESTree.ImportAttribute[] | undefined,
) {
	let result = `${value.length}:${value}`;

	if (typeof attributes === 'undefined') return result;

	for (const { key, value } of attributes) {
		const name = moduleExportName(key);
		result += `${name.length}:${name}${value.value.length}:${value.value}`;
	}
	return result;
}

function exportEvaluation({ specifiers, exportKind }: ESTree.ExportNamedDeclaration): Evaluation {
	if (exportKind === 'type') return 'never';
	return specifiers.length === 0 || specifiers.some(({ exportKind }) => exportKind !== 'type')
		? 'always'
		: 'may';
}

/** The evaluation of an import declaration that holds only the given specifiers. */
export function importEvaluation(
	sourceCode: SourceCode,
	declaration: ESTree.ImportDeclaration,
	specifiers: readonly ESTree.ImportDeclarationSpecifier[],
): Evaluation {
	// A deferred or source phase import does not evaluate its module.
	if (declaration.importKind === 'type' || isPhased(declaration)) return 'never';
	return specifiers.length === 0 ||
		specifiers.some(specifier => importsValue(sourceCode, specifier))
		? 'always'
		: 'may';
}

/** Whether a declaration is an `import defer` or `import source`. Parsers without support for phases omit the field. */
export function isPhased({ phase }: ESTree.ImportDeclaration) {
	return typeof phase === 'string';
}

/** Whether the file uses the value of an imported name, so that TypeScript keeps its import. */
function importsValue(sourceCode: SourceCode, specifier: ESTree.ImportDeclarationSpecifier) {
	if (specifier.type === 'ImportSpecifier' && specifier.importKind === 'type') return false;

	const variable = declaredVariable(sourceCode, specifier, specifier.local);
	return variable?.references.some(isCertainValueUse) === true;
}

/** Whether a reference reads a value. An export can name an interface, whose import TypeScript erases. */
function isCertainValueUse(reference: Reference) {
	const { type } = reference.identifier.parent;
	return (
		type !== 'ExportSpecifier' && type !== 'ExportDefaultDeclaration' && isValueUse(reference)
	);
}
