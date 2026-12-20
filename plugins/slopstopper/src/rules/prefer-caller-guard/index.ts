import { defineRule, type ESTree, type SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { BindingIndex } from '#ast/bindings.ts';
import { caseComparandsOf, isCaseLiteral } from '#ast/case-comparand.ts';
import { unwrap } from '#ast/discriminant.ts';
import { enclosingFunction } from '#ast/functions.ts';
import { messageLabel } from '#ast/labels.ts';
import { isNullLiteral, isUndefined } from '#ast/literals.ts';
import { outermostWrapper } from '#ast/members.ts';

import { isSentinelGuard } from './sentinel.ts';

type Helper = ESTree.Function | ESTree.ArrowFunctionExpression;

export const PREFER_CALLER_GUARD = defineRule({
	meta: {
		type: 'suggestion',
		docs: {
			description:
				'Prefer checking sentinel values in the caller before invoking a helper that would do nothing.',
		},
		messages: {
			callerGuard:
				'This helper does nothing when `{{test}}` is {{outcome}}. Move the check to the caller or inline callback and narrow the parameter.',
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		const bindings = new BindingIndex(sourceCode);
		const isConstant = caseComparandsOf(bindings);
		const excluded = new WeakSet<Helper>();
		return {
			ReturnStatement(node) {
				if (node.argument !== null && !isUndefined(sourceCode, unwrap(node.argument))) {
					exclude(node);
				}
			},
			ThrowStatement: exclude,
			'FunctionDeclaration:exit': check,
			'FunctionExpression:exit': check,
			'ArrowFunctionExpression:exit': check,
		};

		function exclude(node: ESTree.Statement) {
			const helper = enclosingFunction(node);
			if (helper !== null) excluded.add(helper);
		}

		function check(helper: Helper) {
			if (helper.body === null || excluded.has(helper) || !isHelper(sourceCode, helper)) {
				return;
			}

			const guard = guardOf(sourceCode, helper.body);
			if (guard === null) return;

			const { test, skipWhenTrue } = guard;
			if (!isSentinelGuard({ bindings, isConstant, helper }, test, skipWhenTrue)) return;

			context.report({
				node: test,
				messageId: 'callerGuard',
				data: {
					test: messageLabel(sourceCode.getText(test)),
					outcome: skipWhenTrue ? 'truthy' : 'falsy',
				},
			});
		}
	},
});

/** An inline callback already owns the decision to call a helper. Computed defaults and patterns can run work before the test. */
function isHelper(sourceCode: SourceCode, helper: Helper) {
	if (helper.generator || helper.params.length === 0) return false;
	for (const param of helper.params) {
		switch (param.type) {
			case 'Identifier':
				continue;
			case 'AssignmentPattern': {
				if (param.left.type !== 'Identifier') return false;

				const value = unwrap(param.right);
				if (
					!isCaseLiteral(value) &&
					!isNullLiteral(value) &&
					!isUndefined(sourceCode, value)
				) {
					return false;
				}
				continue;
			}
			case 'ObjectPattern':
			case 'ArrayPattern':
			case 'RestElement':
			case 'TSParameterProperty':
				return false;
		}
	}

	if (helper.type === 'FunctionDeclaration') return true;

	const { parent } = outermostWrapper(helper);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only bindings and ordinary methods name helpers.
	switch (parent.type) {
		case 'MethodDefinition':
			return parent.kind === 'method';
		case 'Property':
			return parent.kind === 'init';
		case 'PropertyDefinition':
		case 'VariableDeclarator':
			return true;
		default:
			return false;
	}
}

/** A bare return must skip the entire tail. Without a return, the guarded branch must own the entire body. */
function guardOf(sourceCode: SourceCode, body: NonNullable<Helper['body']>) {
	if (body.type !== 'BlockStatement') {
		const expression = unwrap(body);
		return expression.type === 'UnaryExpression' && expression.operator === 'void'
			? expressionGuard(sourceCode, unwrap(expression.argument))
			: null;
	}

	const [first, ...rest] = body.body;
	if (typeof first === 'undefined') return null;

	const only = rest.length === 0;
	if (only && first.type === 'ExpressionStatement') {
		return expressionGuard(sourceCode, unwrap(first.expression));
	}
	if (first.type !== 'IfStatement') return null;

	const { test, consequent, alternate } = first;
	const skips = isEmptyReturn(consequent);
	if (isEmptyBranch(consequent) || (alternate !== null && isEmptyBranch(alternate))) return null;

	if (!only) return skips && alternate === null ? { test, skipWhenTrue: true } : null;

	const skipsAlternate = alternate === null || isEmptyReturn(alternate);
	return skips === skipsAlternate ? null : { test, skipWhenTrue: skips };
}

function isEmptyBranch(statement: ESTree.Statement) {
	return statement.type === 'BlockStatement'
		? statement.body.length === 0
		: statement.type === 'EmptyStatement';
}

/** Value returns disqualify the function before this check. */
function isEmptyReturn(statement: ESTree.Statement): boolean {
	if (statement.type !== 'BlockStatement') return statement.type === 'ReturnStatement';

	const first = onlyElement(statement.body);
	return first?.type === 'ReturnStatement';
}

function expressionGuard(sourceCode: SourceCode, expression: ESTree.Expression) {
	if (expression.type === 'LogicalExpression' && expression.operator !== '??') {
		return { test: expression.left, skipWhenTrue: expression.operator === '||' };
	}
	if (expression.type !== 'ConditionalExpression') return null;

	const { test, consequent, alternate } = expression;
	const skips = isUndefined(sourceCode, unwrap(consequent));
	return skips === isUndefined(sourceCode, unwrap(alternate))
		? null
		: { test, skipWhenTrue: skips };
}
