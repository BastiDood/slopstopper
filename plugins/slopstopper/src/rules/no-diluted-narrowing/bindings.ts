import type { ESTree, SourceCode } from '@oxlint/plugins';

import { declaredVariable } from '#ast/bindings.ts';

import type { RuntimeFunction } from './conditions.ts';

/** The class member that a function implements. */
export function memberOf({ parent }: RuntimeFunction) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these nodes hold a member.
	switch (parent.type) {
		case 'MethodDefinition':
		case 'PropertyDefinition':
			return parent;
		default:
			return null;
	}
}

/** The variable that names a function declaration or that a function initializes. */
export function functionVariable(sourceCode: SourceCode, fn: RuntimeFunction) {
	const { parent } = fn;
	let declaration: ESTree.Node = fn;
	let { id }: { id: ESTree.Node | null } = fn;
	if (parent.type === 'VariableDeclarator') {
		declaration = parent;
		({ id } = parent);
	} else if (fn.type !== 'FunctionDeclaration') {
		return null;
	}
	return id?.type === 'Identifier'
		? (declaredVariable(sourceCode, declaration, id) ?? null)
		: null;
}
