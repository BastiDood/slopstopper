import type { CreateRule, ESTree } from '@oxlint/plugins';

import { unwrap } from '#ast/discriminant.ts';
import { functionOf, returnedCallback } from '#ast/functions.ts';
import { callbackCall } from '#ast/known-arrays.ts';
import type { OperandClaims } from '#ast/logical-operands.ts';
import { propertyName } from '#ast/property-keys.ts';

import { IterationChecker } from './iteration.ts';

export const NO_EMPTY_ITERATION_FALLBACK = {
	meta: {
		type: 'suggestion',
		docs: {
			description:
				'Disallow empty arrays used to skip iteration, default destructuring or discard elements in `.flatMap`.',
		},
		hasSuggestions: true,
		messages: {
			iterationFallback:
				'Remove `{{fallback}}`. Evaluate `{{value}}` once and guard it with an explicit `if` before iteration. Check any further optional links separately.',
			destructure:
				'Guard `{{value}}` with an explicit `if` before destructuring. Check any further optional links separately.',
			defaultPattern:
				'Check the input with an explicit `if` before destructuring it instead of defaulting the pattern to `[]`.',
			flatMapFallback:
				'Returning `[]` from `.flatMap` discards an element. Avoid temporary arrays by using `.reduce` with an explicit `if` to push matching results into one accumulator.',
			guardLoop:
				'Wrap the loop in an explicit presence check. Suppress this diagnostic if the guard would change behavior.',
		},
		schema: [],
	},
	create(context, claims?: OperandClaims) {
		const checker = new IterationChecker(context, claims);
		return {
			ForOfStatement({ right }) {
				checker.check(right, 'iterationFallback');
			},
			ArrayPattern({ parent }) {
				// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only direct array sources and pattern defaults.
				switch (parent.type) {
					case 'VariableDeclarator':
						if (parent.init !== null) checker.check(parent.init, 'destructure');
						break;
					case 'AssignmentExpression':
						checker.check(parent.right, 'destructure');
						break;
					case 'AssignmentPattern':
						checker.check(parent.right, 'defaultPattern');
						break;
				}
			},
			CallExpression({ callee }) {
				const member = unwrap(callee);
				if (member.type !== 'MemberExpression') return;

				const name = propertyName(member.property, member.computed);
				if (name !== null && isIterationMethod(name)) {
					checker.check(member.object, 'iterationFallback');
				}
			},
			ArrowFunctionExpression({ body }) {
				if (body.type !== 'BlockStatement') checkReturn(checker, body);
			},
			ReturnStatement({ argument }) {
				if (argument !== null) checkReturn(checker, argument);
			},
		};
	},
} satisfies CreateRule;

function checkReturn(checker: IterationChecker, value: ESTree.Expression) {
	const result = unwrap(value);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Skip unrelated returns before looking up their enclosing function.
	switch (result.type) {
		case 'ArrayExpression':
		case 'Identifier':
		case 'ConditionalExpression':
		case 'LogicalExpression':
			break;
		default:
			return;
	}

	const callback = returnedCallback(value);
	if (callback === null || callbackCall(callback, 'flatMap') === null) return;

	// Async and generator callbacks return promises or iterators, never the returned array itself.
	const fn = functionOf(unwrap(callback));
	if (fn !== null && !fn.async && !fn.generator) checker.check(value, { flatMap: callback });
}

function isIterationMethod(name: string) {
	switch (name) {
		case 'entries':
		case 'keys':
		case 'values':
		case 'every':
		case 'filter':
		case 'find':
		case 'findIndex':
		case 'findLast':
		case 'findLastIndex':
		case 'flatMap':
		case 'forEach':
		case 'map':
		case 'reduce':
		case 'reduceRight':
		case 'some':
			return true;
		default:
			return false;
	}
}
