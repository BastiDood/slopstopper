import type { ESTree } from '@oxlint/plugins';

import { type BindingIndex, constInitializer, isGlobal } from '#ast/bindings.ts';
import { type CaseComparand, unwrap } from '#ast/discriminant.ts';
import { absenceComparison, absenceKind, isEmptyLiteral, negatedNumber } from '#ast/literals.ts';
import { isEquality, isInequality } from '#ast/operators.ts';
import { propertyName } from '#ast/property-keys.ts';

interface GuardContext {
	bindings: BindingIndex;
	isConstant: CaseComparand;
	helper: ESTree.Function | ESTree.ArrowFunctionExpression;
}

/** Follow the no-work path. Equality must exclude a sentinel, not select one case to process. */
export function isSentinelGuard(
	context: GuardContext,
	test: ESTree.Expression,
	skipWhenTrue: boolean,
): boolean {
	const node = unwrap(test);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only direct tests of inputs and their combinations qualify.
	switch (node.type) {
		case 'UnaryExpression':
			return node.operator === '!' && isSentinelGuard(context, node.argument, !skipWhenTrue);
		case 'LogicalExpression': {
			const expected = skipWhenTrue ? '||' : '&&';
			return (
				node.operator === expected &&
				isSentinelGuard(context, node.left, skipWhenTrue) &&
				isSentinelGuard(context, node.right, skipWhenTrue)
			);
		}
		case 'BinaryExpression': {
			if (node.left.type === 'PrivateIdentifier') return false;

			const left = unwrap(node.left);
			const right = unwrap(node.right);
			const { operator } = node;
			if (isEquality(operator)) {
				// NaN is the only value unequal to itself.
				const self =
					left.type === 'Identifier' &&
					right.type === 'Identifier' &&
					left.name === right.name;
				return self
					? skipWhenTrue === isInequality(operator) && isParameter(context, left)
					: skipWhenTrue !== isInequality(operator) &&
							(comparesSentinel(context, left, right) ||
								comparesSentinel(context, right, left));
			}

			// Normalize operand order without negating a comparison that could involve NaN.
			// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only relational operators test index and count boundaries.
			switch (operator) {
				case '<':
				case '<=':
					return skipWhenTrue
						? isLowerBound(right, operator === '<=') && isInput(context, left)
						: isLowerBound(left, operator === '<') && isInput(context, right);
				case '>':
				case '>=':
					return skipWhenTrue
						? isLowerBound(left, operator === '>=') && isInput(context, right)
						: isLowerBound(right, operator === '>') && isInput(context, left);
				default:
					return false;
			}
		}
		case 'CallExpression':
			return isNumericGuard(context, node, skipWhenTrue);
		default:
			return !skipWhenTrue && isInput(context, node);
	}
}

/** A failed lookup can be excluded by testing against zero or by excluding -1 itself. */
function isLowerBound(value: ESTree.Expression, includesBoundary: boolean) {
	return value.type === 'Literal'
		? value.value === 0
		: includesBoundary && negatedNumber(value) === -1;
}

function isNumericGuard(
	context: GuardContext,
	{ callee, arguments: args }: ESTree.CallExpression,
	skipWhenTrue: boolean,
) {
	if (callee.type !== 'MemberExpression') return false;

	const [first, second, ...rest] = args;
	if (rest.length > 0) return false;
	if (typeof first === 'undefined' || first.type === 'SpreadElement') return false;

	const { sourceCode } = context.bindings;
	const method = propertyName(callee.property, callee.computed);
	const expected = skipWhenTrue ? 'isNaN' : 'isFinite';
	return isGlobal(sourceCode, callee.object, 'Number')
		? args.length === 1 && method === expected && isParameter(context, unwrap(first))
		: skipWhenTrue &&
				method === 'is' &&
				isGlobal(sourceCode, callee.object, 'Object') &&
				typeof second !== 'undefined' &&
				second.type !== 'SpreadElement' &&
				((isGlobal(sourceCode, second, 'NaN') && isParameter(context, unwrap(first))) ||
					(isGlobal(sourceCode, first, 'NaN') && isParameter(context, unwrap(second))));
}

function comparesSentinel(
	context: GuardContext,
	input: ESTree.Expression,
	sentinel: ESTree.Expression,
) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- A guard can inspect the value, its presence, or a collection count.
	switch (input.type) {
		case 'UnaryExpression': {
			const absence = absenceComparison(context.bindings.sourceCode, input, sentinel);
			return absence !== null && isParameter(context, unwrap(absence.target));
		}
		case 'MemberExpression':
			return sentinel.type === 'Literal' && sentinel.value === 0 && isInput(context, input);
		default:
			if (!isParameter(context, input)) return false;
	}

	const { bindings, isConstant } = context;
	const { sourceCode } = bindings;
	const definition = sentinel.type === 'Identifier' ? bindings.onlyDefinition(sentinel) : null;
	if (definition?.type === 'Parameter') return false;
	if (absenceKind(sourceCode, sentinel) !== null || isConstant(sentinel)) {
		return true;
	}
	if (sentinel.type === 'UnaryExpression' && sentinel.operator === '-') {
		return (
			isGlobal(sourceCode, sentinel.argument, 'Infinity') ||
			(sentinel.argument.type === 'Literal' && typeof sentinel.argument.value === 'bigint')
		);
	}
	if (isGlobal(sourceCode, sentinel, 'Infinity')) return true;
	if (definition === null) return false;

	const initializer = constInitializer(definition);
	if (initializer === null) return false;

	const value = unwrap(initializer);
	return (
		isEmptyLiteral(value) ||
		absenceKind(sourceCode, value) !== null ||
		(value.type === 'CallExpression' && isGlobal(sourceCode, value.callee, 'Symbol'))
	);
}

function isInput(context: GuardContext, node: ESTree.Expression) {
	if (node.type !== 'MemberExpression') return isParameter(context, node);

	const key = propertyName(node.property, node.computed);
	switch (key) {
		case null:
			return false;
		case 'length':
		case 'size':
			return isParameter(context, unwrap(node.object));
		default:
			return false;
	}
}

function isParameter({ bindings, helper }: GuardContext, node: ESTree.Expression) {
	if (node.type !== 'Identifier') return false;

	const definition = bindings.onlyDefinition(node);
	return definition?.type === 'Parameter' && definition.node === helper;
}
