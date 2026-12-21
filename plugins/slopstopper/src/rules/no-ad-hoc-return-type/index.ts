import { defineRule, type ESTree, type SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { resolvedVariable } from '#ast/bindings.ts';
import { globalTypeName } from '#ast/type-aliases.ts';

export const NO_AD_HOC_RETURN_TYPE = defineRule({
	meta: {
		type: 'suggestion',
		docs: {
			description:
				'Require a named `ReturnType` alias immediately before the declaration it describes.',
		},
		messages: {
			adHoc: 'Keep `ReturnType` in a named type alias immediately before its target declaration. If the target comes from another module, import its result type.',
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		return {
			TSTypeReference(node) {
				const { typeName } = node;
				if (typeName.type !== 'Identifier' || typeName.name !== 'ReturnType') return;
				if (globalTypeName(sourceCode, node) === null) return;
				if (isCollocated(sourceCode, node)) return;
				context.report({ node, messageId: 'adHoc' });
			},
		};
	},
});

/** Follow the target's binding, including the root of a method like `typeof api.read`. */
function isCollocated(sourceCode: SourceCode, node: ESTree.TSTypeReference) {
	const alias = resultAlias(node);
	if (alias === null) return false;

	const target = onlyElement(node.typeArguments?.params ?? []);
	let name: ESTree.TSTypeQuery['exprName'] | ESTree.TSTypeReference['typeName'];
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only value queries and type references name a target.
	switch (target?.type) {
		case 'TSTypeQuery':
			name = target.exprName;
			break;
		case 'TSTypeReference':
			name = target.typeName;
			break;
		default:
			return false;
	}

	while (name.type === 'TSQualifiedName') name = name.left;

	if (name.type !== 'Identifier') return false;

	const variable = resolvedVariable(sourceCode, name);
	if (variable === null) return false;
	for (const { node } of variable.defs) {
		const declaration = node.type === 'VariableDeclarator' ? node.parent : node;
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only local declarations can own a result alias.
		switch (declaration.type) {
			case 'VariableDeclaration':
			case 'FunctionDeclaration':
			case 'TSDeclareFunction':
			case 'ClassDeclaration':
				if (target.type !== 'TSTypeQuery') continue;
				break;
			case 'TSTypeAliasDeclaration':
			case 'TSInterfaceDeclaration':
				if (target.type !== 'TSTypeReference') continue;
				break;
			case 'TSTypeParameter':
				return declaration.parent === alias.typeParameters;
			default:
				continue;
		}
		if (immediatelyPrecedes(sourceCode, alias, declaration)) return true;
	}
	return false;
}

/** A result may be unwrapped before it gets its name, as in `Awaited<ReturnType<typeof load>>`. */
function resultAlias(node: ESTree.TSTypeReference) {
	let type = node;
	while (type.parent.type === 'TSTypeParameterInstantiation') {
		const wrapper = type.parent.parent;
		if (wrapper.type !== 'TSTypeReference' || type.parent.params.length !== 1) return null;
		type = wrapper;
	}
	return type.parent.type === 'TSTypeAliasDeclaration' ? type.parent : null;
}

/** Comments and whitespace can separate the declarations, but no other statement can. */
function immediatelyPrecedes(
	sourceCode: SourceCode,
	alias: ESTree.TSTypeAliasDeclaration,
	declaration: ESTree.Node,
) {
	const statement = exportedStatement(alias);
	const owner = exportedStatement(declaration);
	if (owner.parent !== statement.parent) return false;

	const next = sourceCode.getTokenAfter(statement);
	return next?.range[0] === owner.range[0];
}

function exportedStatement(node: ESTree.Node) {
	const { parent } = node;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only exports wrap the declaration in another statement.
	switch (parent?.type) {
		case 'ExportNamedDeclaration':
		case 'ExportDefaultDeclaration':
			return parent;
		default:
			return node;
	}
}
