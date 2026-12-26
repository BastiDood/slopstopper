import type { ESTree, SourceCode } from '@oxlint/plugins';

import { declaredVariable, readsOf } from '#ast/bindings.ts';
import { hasNode } from '#ast/has-node.ts';
import { moduleExportName } from '#ast/names.ts';

/** A statement that exports the value that a name has when it runs: `export default x` or `export const y = x`. */
type SnapshotExport = ESTree.ExportDefaultDeclaration | ESTree.ExportNamedDeclaration;

/** An export of a local name, as in `export { x }`, or a snapshot of it. */
export interface LocalExport {
	readonly node: ESTree.ExportSpecifier | SnapshotExport;
	/** The source text of the public name. */
	readonly exported: string;
}

/** A specifier that imports one name, unlike a namespace import. */
export type NameSpecifier = ESTree.ImportSpecifier | ESTree.ImportDefaultSpecifier;

export interface ImportedName {
	readonly specifier: NameSpecifier;
	readonly declaration: ESTree.ImportDeclaration;
	/** The top-level exports of the name without a source, in source order. */
	readonly exports: readonly LocalExport[];
	/** Whether the file does anything with the name other than export it. */
	readonly used: boolean;
}

/** The names that a declaration imports, except those that a local declaration merges with. */
export function importedNames(sourceCode: SourceCode, declaration: ESTree.ImportDeclaration) {
	const names: ImportedName[] = [];
	for (const specifier of declaration.specifiers) {
		// `oxc/no-barrel-file` reports every re-export of a namespace.
		if (specifier.type === 'ImportNamespaceSpecifier') continue;

		const variable = declaredVariable(sourceCode, specifier, specifier.local);
		if (variable?.defs.length !== 1) continue;

		const exports: LocalExport[] = [];
		for (const { identifier } of variable.references) {
			const local = localExport(sourceCode, identifier);
			if (local !== null) exports.push(local);
		}
		names.push({
			specifier,
			declaration,
			exports,
			used: exports.length < variable.references.length,
		});
	}
	return names;
}

/** The top-level export without a source that exports exactly an identifier. */
function localExport(sourceCode: SourceCode, identifier: ESTree.Node): LocalExport | null {
	const { parent } = identifier;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these nodes export a local name.
	switch (parent?.type) {
		case 'ExportSpecifier':
			return parent.parent.parent?.type === 'Program'
				? { node: parent, exported: sourceCode.getText(parent.exported) }
				: null;
		case 'ExportDefaultDeclaration':
			return parent.parent.type === 'Program' ? { node: parent, exported: 'default' } : null;
		case 'VariableDeclarator':
			return parent.init === identifier ? exportedAlias(sourceCode, parent) : null;
		default:
			return null;
	}
}

/** The export `export const y = x` when it only renames `x`: without a type or another use of `y`. */
function exportedAlias(sourceCode: SourceCode, declarator: ESTree.VariableDeclarator) {
	const { id, parent: declaration } = declarator;
	if (
		id.type !== 'Identifier' ||
		hasNode(id.typeAnnotation) ||
		declaration.type !== 'VariableDeclaration' ||
		declaration.kind !== 'const' ||
		declaration.declarations.length !== 1
	) {
		return null;
	}

	const { parent: statement } = declaration;
	if (statement.type !== 'ExportNamedDeclaration' || statement.parent.type !== 'Program') {
		return null;
	}

	const variable = declaredVariable(sourceCode, declarator, id);
	if (variable?.defs.length !== 1) return null;

	const { length } = readsOf(variable);
	return length > 0 ? null : ({ node: statement, exported: id.name } satisfies LocalExport);
}

/** The name under which the source exports an imported name. */
export function sourceName(specifier: NameSpecifier) {
	return specifier.type === 'ImportDefaultSpecifier'
		? 'default'
		: moduleExportName(specifier.imported);
}

/** Whether a specifier imports only a type, through its own `type` modifier or that of its declaration. */
export function importsType(
	declaration: ESTree.ImportDeclaration,
	specifier: ESTree.ImportDeclarationSpecifier,
) {
	return (
		declaration.importKind === 'type' ||
		(specifier.type === 'ImportSpecifier' && specifier.importKind === 'type')
	);
}

/** Whether an export exports only a type, through its own `type` modifier or that of its declaration. */
export function exportsType(node: LocalExport['node']) {
	return (
		node.exportKind === 'type' ||
		(node.parent.type === 'ExportNamedDeclaration' && node.parent.exportKind === 'type')
	);
}
