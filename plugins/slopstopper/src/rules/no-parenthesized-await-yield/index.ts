import { defineRule, type ESTree } from '@oxlint/plugins';

import { openingParenthesis } from '#ast/negation.ts';

export const NO_PARENTHESIZED_AWAIT_YIELD = defineRule({
	meta: {
		type: 'suggestion',
		docs: { description: 'Keep await and yield expressions out of grouping parentheses.' },
		messages: {
			grouped:
				'Remove the grouping parentheses if redundant. Otherwise bind the result to a local before using it.',
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		return { AwaitExpression: check, YieldExpression: check };
		function check(node: ESTree.AwaitExpression | ESTree.YieldExpression) {
			const { parent } = node;
			// Unicorn owns direct member access on an awaited result, including its fixes.
			if (
				node.type === 'AwaitExpression' &&
				parent.type === 'MemberExpression' &&
				parent.object === node
			) {
				return;
			}
			if (openingParenthesis(sourceCode, node) === null) return;

			// A sole argument shares its surrounding parentheses with the call.
			// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only argument lists own the closing delimiter here.
			switch (parent.type) {
				case 'CallExpression':
				case 'NewExpression':
				case 'ImportExpression': {
					const closing = sourceCode.getTokenAfter(node);
					if (closing?.range[1] === parent.range[1]) return;
					break;
				}
			}

			context.report({ node, messageId: 'grouped' });
		}
	},
});
