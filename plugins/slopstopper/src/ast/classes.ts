import type { ESTree } from '@oxlint/plugins';

/**
 * The class body whose member binds `this` at the given node, and whether `this` is its class side (`isStatic`) or its
 * instance side. Returns `null` when no class member binds it. Arrow functions inherit `this`, while any other function,
 * computed key, decorator, or nested class rebinds it.
 */
export function thisOwner(node: ESTree.Node) {
	let child = node;
	for (let current = node.parent; current !== null; current = current.parent) {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only a few of the several hundred node types matter, so `default` covers the rest.
		switch (current.type) {
			case 'FunctionExpression':
			case 'FunctionDeclaration': {
				const method = current.parent;
				return method.type === 'MethodDefinition' &&
					method.value === current &&
					!hasThisParameter(current)
					? { body: method.parent, isStatic: method.static }
					: null;
			}
			case 'PropertyDefinition':
			case 'AccessorProperty':
				return current.value === child
					? { body: current.parent, isStatic: current.static }
					: null;
			case 'StaticBlock':
				return { body: current.parent, isStatic: true };
			case 'ClassBody':
			case 'ClassDeclaration':
			case 'ClassExpression':
				return null;
			default:
				child = current;
		}
	}
	return null;
}

function hasThisParameter({ params: [first] }: ESTree.Function) {
	return first?.type === 'Identifier' && first.name === 'this';
}
