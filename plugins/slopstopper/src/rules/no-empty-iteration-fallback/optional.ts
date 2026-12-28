import type { ESTree, SourceCode } from '@oxlint/plugins';

import { unwrap } from '#ast/discriminant.ts';
import { messageLabel } from '#ast/labels.ts';
import { isNeverOrTopType, typeAtLocation, type TypeServices } from '#type-services.ts';

/** The first value that can short-circuit a chain, or the entire source when it has no such link. */
export function guardTarget(
	sourceCode: SourceCode,
	services: TypeServices | null,
	value: ESTree.Expression,
) {
	const receiver = firstOptionalReceiver(services, unwrap(value));
	return messageLabel(sourceCode.getText(receiver ?? value));
}

/** The first branch that can supply an absent value to a template. */
export function optionalSource(
	services: TypeServices | null,
	value: ESTree.Expression,
): ESTree.Expression | null {
	const node = unwrap(value);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only choices can select another source.
	switch (node.type) {
		case 'ConditionalExpression':
			return (
				optionalSource(services, node.consequent) ??
				optionalSource(services, node.alternate)
			);
		case 'LogicalExpression':
			if (node.operator === '&&') {
				const left = optionalSource(services, node.left);
				if (left !== null) return left;
			}
			return optionalSource(services, node.right);

		default:
			return nullability(services, value) === true ||
				firstOptionalReceiver(services, node) !== null
				? value
				: null;
	}
}

/** Follow only the receiver path within one chain. Arguments, computed keys, and nested chains have separate paths. */
function firstOptionalReceiver(
	services: TypeServices | null,
	node: ESTree.Expression,
): ESTree.Expression | null {
	let receiver: ESTree.Expression;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only calls and members continue a chain.
	switch (node.type) {
		case 'TSNonNullExpression':
			return firstOptionalReceiver(services, node.expression);
		case 'CallExpression':
			receiver = node.callee;
			break;
		case 'MemberExpression':
			receiver = node.object;
			break;
		default:
			return null;
	}

	const earlier = firstOptionalReceiver(services, receiver);
	if (earlier !== null) return earlier;

	return node.optional && nullability(services, receiver) !== false ? receiver : null;
}

/** Whether the type admits absence, or `null` when the checker cannot establish either outcome. */
function nullability(services: TypeServices | null, node: ESTree.Expression) {
	if (services === null) return null;

	const { checker } = services;
	// Without `strictNullChecks`, the checker erases nullish members from types.
	if (checker.isTypeAssignableTo(checker.getNullType(), checker.getStringType())) return null;

	const type = typeAtLocation(services, node);
	if (type === null) return null;

	const constraint = type.isTypeParameter() ? checker.getBaseConstraintOfType(type) : type;
	return typeof constraint === 'undefined' || isNeverOrTopType(checker, constraint)
		? null
		: checker.getNonNullableType(constraint) !== constraint;
}
