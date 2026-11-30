import { defineRule, type ESTree, type Variable } from '@oxlint/plugins';

import { isFunction } from '#ast/functions.ts';
import { messageLabel } from '#ast/labels.ts';

/**
 * Reports a catch clause that binds the caught error but neither references it nor rethrows. A catch clause either uses
 * the error (to recover, record, or inspect it) or rethrows. A `throw` counts when it leaves the catch clause body:
 * not inside a nested function or class, and not inside the `try` block of a nested `try` statement that catches it.
 */
export const HANDLE_OR_RETHROW = defineRule({
	meta: {
		type: 'problem',
		docs: {
			description: 'Require catch clauses to either use the caught error or rethrow.',
		},
		messages: {
			swallowed:
				'This catch block discards `{{error}}`. Either recover from it and record it here, or rethrow it: rethrow unexpected errors unchanged, and wrap expected ones with `{ cause }`.',
		},
		schema: [],
	},
	create(context) {
		const throwingClauses = new Set<ESTree.CatchClause>();

		return {
			ThrowStatement(node) {
				addThrowingClauses(throwingClauses, node);
			},
			'CatchClause:exit'(node) {
				const isThrowing = throwingClauses.delete(node);
				const { param } = node;
				if (param === null || isThrowing) return;

				const { sourceCode } = context;
				if (isReferenced(sourceCode.getDeclaredVariables(node))) return;

				const error = messageLabel(sourceCode.getText(param));
				context.report({ node, messageId: 'swallowed', data: { error } });
			},
		};
	},
});

/**
 * Adds every catch clause that a `throw` statement leaves, walking outward until a nested function or class, or until
 * the `try` block of a `try` statement that catches the error.
 */
function addThrowingClauses(clauses: Set<ESTree.CatchClause>, statement: ESTree.ThrowStatement) {
	let child: ESTree.Node = statement;
	let current: ESTree.Node | null = statement.parent;
	while (current !== null && !isDeferredBoundary(current)) {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only a few of the several hundred node types matter, so `default` covers the rest.
		switch (current.type) {
			case 'TryStatement':
				if (current.block === child && current.handler !== null) return;
				break;
			case 'CatchClause':
				clauses.add(current);
				break;
			default:
				break;
		}
		child = current;
		current = current.parent;
	}
}

/** Whether code references the caught error at all. */
function isReferenced(variables: readonly Variable[]) {
	return variables.some(({ references }) => references.length > 0);
}

/** Whether a node starts code that does not run as part of the enclosing catch clause body: nested functions and classes. */
function isDeferredBoundary(node: ESTree.Node) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- `isFunction` covers the function kinds, so `default` covers the rest.
	switch (node.type) {
		case 'ClassDeclaration':
		case 'ClassExpression':
			return true;
		default:
			return isFunction(node);
	}
}
