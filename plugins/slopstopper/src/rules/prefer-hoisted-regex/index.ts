import { defineRule, type ESTree } from '@oxlint/plugins';

import { isFunction } from '#ast/functions.ts';

export const PREFER_HOISTED_REGEX = defineRule({
	meta: {
		type: 'suggestion',
		docs: { description: 'Hoist repeatedly evaluated stateless regex literals.' },
		messages: {
			hoist: 'Move this stateless regex to a top-level const so repeated evaluations reuse it.',
		},
		schema: [],
	},
	create(context) {
		return {
			Literal(node) {
				if (!('regex' in node)) return;

				const { flags } = node.regex;
				if (flags.includes('g') || flags.includes('y')) return;
				if (isRepeated(node)) context.report({ node, messageId: 'hoist' });
			},
		};
	},
});

function isRepeated(node: ESTree.Node) {
	let child = node;
	while (child.parent !== null) {
		const { parent } = child;
		if (isFunction(parent)) return true;
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Other ancestors do not introduce repetition.
		switch (parent.type) {
			case 'WhileStatement':
			case 'DoWhileStatement':
				return true;
			case 'ForStatement':
				if (child !== parent.init) return true;
				break;
			case 'ForInStatement':
			case 'ForOfStatement':
				if (child !== parent.right) return true;
				break;
			case 'PropertyDefinition':
			case 'AccessorProperty':
				if (!parent.static && child === parent.value) return true;
				break;
		}
		child = parent;
	}
	return false;
}
