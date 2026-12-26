import type { ESTree, SourceCode } from '@oxlint/plugins';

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
