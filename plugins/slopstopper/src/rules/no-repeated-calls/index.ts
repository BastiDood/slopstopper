import { defineRule, type ESTree } from '@oxlint/plugins';

import { BindingIndex } from '#ast/bindings.ts';
import { holdsStatements } from '#ast/decisions.ts';
import { hasOptionalLink } from '#ast/members.ts';
import { isLogicalAssignment } from '#ast/operators.ts';

import { Operations } from './operations.ts';

export const NO_REPEATED_CALLS = defineRule({
	meta: {
		type: 'suggestion',
		docs: { description: 'Review repeated call expressions with the same stable inputs.' },
		messages: {
			report: 'This call repeats an earlier expression. Reuse its result if the calls are interchangeable.',
			reapplied:
				'The same string method is applied to its own result. Check whether the second call is needed.',
		},
		schema: [],
	},
	create(context) {
		const operations = new Operations(new BindingIndex(context.sourceCode));
		const seen = new WeakMap<ESTree.Node, Map<string, boolean>>();
		return {
			'CallExpression:exit'(node) {
				if (node.parent.type === 'ExpressionStatement') return;

				const key = operations.identify(node);
				if (key === null) return;
				if (key === 'reapplied') {
					context.report({ node, messageId: 'reapplied' });
					return;
				}

				// A guaranteed earlier call is available inside a branch, never the other way around.
				let region: ESTree.Node | null = null;
				let child: ESTree.Node = node;
				while (true) {
					const prior = seen.get(child);
					const reported = prior?.get(key);
					if (typeof reported !== 'undefined') {
						if (!reported) {
							prior?.set(key, true);
							context.report({ node, messageId: 'report' });
						}
						return;
					}

					const { parent }: ESTree.Node = child;
					if (parent === null || isBoundary(parent)) break;
					if (region === null && conditional(parent, child)) region = child;
					child = parent;
					if (holdsStatements(child)) region ??= child;
				}

				const owner = region ?? child;
				const previous = seen.get(owner);
				if (typeof previous === 'undefined') seen.set(owner, new Map([[key, false]]));
				else previous.set(key, false);
			},
		};
	},
});

function conditional(parent: ESTree.Node, child: ESTree.Node) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only conditional children can skip evaluation.
	switch (parent.type) {
		case 'ConditionalExpression':
		case 'IfStatement':
			return child !== parent.test;
		case 'LogicalExpression':
			return child === parent.right;
		case 'AssignmentExpression':
			return child === parent.right && isLogicalAssignment(parent.operator);
		case 'MemberExpression':
			return child === parent.property && hasOptionalLink(parent);
		case 'CallExpression':
			return child !== parent.callee && hasOptionalLink(parent);
		default:
			return false;
	}
}

function isBoundary(parent: ESTree.Node) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only independently evaluated regions break the path.
	switch (parent.type) {
		case 'ArrowFunctionExpression':
		case 'FunctionExpression':
		case 'FunctionDeclaration':
		case 'SwitchStatement':
		case 'SwitchCase':
		case 'TryStatement':
		case 'ForStatement':
		case 'WhileStatement':
		case 'DoWhileStatement':
		case 'ForOfStatement':
		case 'ForInStatement':
		case 'AssignmentPattern':
		case 'PropertyDefinition':
		case 'AccessorProperty':
			return true;
		default:
			return false;
	}
}
