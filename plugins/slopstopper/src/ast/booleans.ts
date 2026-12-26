import type { ESTree, SourceCode, Variable } from '@oxlint/plugins';

import {
	bindingAnnotation,
	constInitializer,
	resolvedVariable,
	unwrittenDefinition,
} from '#ast/bindings.ts';
import { unwrap } from '#ast/discriminant.ts';
import { isUndefined } from '#ast/literals.ts';
import { isComparison } from '#ast/operators.ts';

/**
 * Whether an expression without wrappers is visibly no boolean: an object, array, string, number, bigint, regular
 * expression, `null`, or template literal, a function or class, JSX, a `new`, update, or `import()` expression, the
 * global `undefined`, a unary operator other than `!` and `delete`, or an arithmetic or bitwise operator. A conditional
 * counts when either branch is visibly no boolean. A `??` counts when its fallback is. Any other expression can be a
 * boolean.
 */
export function isVisiblyNonBoolean(sourceCode: SourceCode, node: ESTree.Expression): boolean {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these expressions show that they are no boolean, so `default` covers the rest.
	switch (node.type) {
		case 'ObjectExpression':
		case 'ArrayExpression':
		case 'TemplateLiteral':
		case 'TaggedTemplateExpression':
		case 'ArrowFunctionExpression':
		case 'FunctionExpression':
		case 'ClassExpression':
		case 'JSXElement':
		case 'JSXFragment':
		case 'NewExpression':
		case 'UpdateExpression':
		case 'ImportExpression':
			return true;
		case 'Literal':
			return typeof node.value !== 'boolean';
		case 'UnaryExpression':
			return yieldsNonBoolean(node.operator);
		case 'BinaryExpression':
			return !isComparison(node.operator);
		case 'ConditionalExpression':
			return (
				isVisiblyNonBoolean(sourceCode, unwrap(node.consequent)) ||
				isVisiblyNonBoolean(sourceCode, unwrap(node.alternate))
			);
		case 'LogicalExpression':
			return node.operator === '??' && isVisiblyNonBoolean(sourceCode, unwrap(node.right));
		case 'Identifier':
			return isUndefined(sourceCode, node);
		default:
			return false;
	}
}

/**
 * Whether an expression is a boolean by its syntax alone: a comparison, a `!`, a boolean literal, a binding with a
 * `boolean` annotation, a `const` with such an initializer, or an `&&` or `||` of such operands.
 */
export function isVisiblyBoolean(sourceCode: SourceCode, expression: ESTree.Expression) {
	const visited = new Set<Variable>();
	return isBoolean(expression);

	function isBoolean(value: ESTree.Expression): boolean {
		const node = unwrap(value);
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Any other expression can hold another value.
		switch (node.type) {
			case 'Literal':
				return typeof node.value === 'boolean';
			case 'UnaryExpression':
				return !yieldsNonBoolean(node.operator);
			case 'BinaryExpression':
				return isComparison(node.operator);
			case 'LogicalExpression':
				return node.operator !== '??' && isBoolean(node.left) && isBoolean(node.right);
			case 'Identifier': {
				const variable = resolvedVariable(sourceCode, node);
				if (variable === null) return false;
				// The first visit decides. A repeated one adds nothing.
				if (visited.has(variable)) return true;
				visited.add(variable);

				const definition = unwrittenDefinition(variable);
				if (definition === null) return false;

				const annotation = bindingAnnotation(definition);
				if (annotation !== null) {
					return annotation.typeAnnotation.type === 'TSBooleanKeyword';
				}

				const initializer = constInitializer(definition);
				return initializer !== null && isBoolean(initializer);
			}
			default:
				return false;
		}
	}
}

/** Whether a unary operator yields no boolean: every one except `!` and `delete`. */
function yieldsNonBoolean(operator: ESTree.UnaryOperator) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only `!` and `delete` yield a boolean, so `default` covers the rest.
	switch (operator) {
		case '!':
		case 'delete':
			return false;
		default:
			return true;
	}
}
