import type { ESTree, Variable } from '@oxlint/plugins';

import type { BindingIndex } from '#ast/bindings.ts';
import { holdsStatements } from '#ast/decisions.ts';

export interface LocalSubject {
	kind: 'local';
	name: string;
	binding: Variable;
	owner: ESTree.Node;
}

interface NonlocalSubject {
	kind: 'imported' | 'global';
	name: string;
}

export type Subject = LocalSubject | NonlocalSubject;

/** Find the target of a built-in `ReturnType` that remains after visiting its value queries. */
export function callableSubject(
	bindings: BindingIndex,
	target: ESTree.TSType | null,
): Subject | null {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only types referencing a declaration can own an alias.
	switch (target?.type) {
		case 'TSTypeQuery':
			return queriedSubject(bindings, target, true);
		case 'TSTypeReference':
			return boundSubject(bindings, target.typeName, 'type', true);
		case 'TSImportType':
			return importedSubject(target);
		default:
			return null;
	}
}

export function queriedSubject(
	bindings: BindingIndex,
	{ exprName }: ESTree.TSTypeQuery,
	reportUnresolved: boolean,
) {
	return exprName.type === 'TSImportType'
		? importedSubject(exprName)
		: boundSubject(bindings, exprName, 'value', reportUnresolved);
}

function boundSubject(
	bindings: BindingIndex,
	name: ESTree.TSTypeName,
	namespace: 'type' | 'value',
	reportUnresolved: boolean,
): Subject | null {
	let root = name;
	while (root.type === 'TSQualifiedName') root = root.left;

	if (root.type !== 'Identifier') return null;

	const binding = bindings.resolve(root);
	if (binding === null) return reportUnresolved ? { kind: 'global', name: root.name } : null;
	if (binding.defs.length === 0) return { kind: 'global', name: root.name };
	if (binding.defs.some(definition => definition.type === 'ImportBinding')) {
		return { kind: 'imported', name: root.name };
	}

	let subject: LocalSubject | null = null;
	for (const { type, node } of binding.defs) {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Parameters and catch bindings use the surrounding declaration as their definition node.
		switch (type) {
			case 'Parameter':
			case 'CatchClause':
				continue;
			default:
				break;
		}

		const declaration = node.type === 'VariableDeclarator' ? node.parent : node;
		if (!ownsDeclaration(declaration, namespace)) continue;

		const owner = exportedStatement(declaration);
		if (owner.parent === null || !holdsStatements(owner.parent)) continue;
		if (subject !== null) {
			const [previous] = subject.owner.range;
			const [start] = owner.range;
			if (previous <= start) continue;
		}
		subject = { kind: 'local', name: root.name, binding, owner };
	}
	return subject;
}

function ownsDeclaration(declaration: ESTree.Node, namespace: 'type' | 'value') {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only declarations that can own a derived alias matter.
	switch (declaration.type) {
		case 'VariableDeclaration':
		case 'FunctionDeclaration':
		case 'TSDeclareFunction':
		case 'ClassDeclaration':
		case 'TSEnumDeclaration':
		case 'TSModuleDeclaration':
			return namespace === 'value';
		case 'TSTypeAliasDeclaration':
		case 'TSInterfaceDeclaration':
			return namespace === 'type';
		default:
			return false;
	}
}

function importedSubject({ qualifier, source }: ESTree.TSImportType): NonlocalSubject {
	return {
		kind: 'imported',
		name:
			qualifier?.type === 'TSQualifiedName'
				? qualifier.right.name
				: (qualifier?.name ?? source.value),
	};
}

export function exportedStatement(node: ESTree.Node) {
	if (node.type === 'Program') return node;

	const { parent } = node;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only exports wrap the declaration in another statement.
	switch (parent.type) {
		case 'ExportNamedDeclaration':
		case 'ExportDefaultDeclaration':
			return parent;
		default:
			return node;
	}
}
