import { defineRule, type ESTree, type SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { LocalValues } from '#ast/array-values.ts';
import { isBuiltinConstructor } from '#ast/bindings.ts';
import { methodTarget } from '#ast/known-arrays.ts';

export const PREFER_FLAT_PROMISE_ALL = defineRule({
	meta: {
		type: 'suggestion',
		docs: {
			description: 'Use a trailing rest binding for the final batch in a Promise.all call.',
		},
		messages: {
			report: 'Consider spreading this batch into the outer Promise.all and collecting its results with a trailing rest binding. Keep the groups separate if scheduling or rejection order matters.',
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		const values = new LocalValues(sourceCode);
		return {
			VariableDeclarator({ id, init }) {
				if (
					id.type !== 'ArrayPattern' ||
					init?.type !== 'AwaitExpression' ||
					init.argument.type !== 'CallExpression'
				) {
					return;
				}

				const outer = batch(sourceCode, init.argument);
				if (
					outer?.type !== 'ArrayExpression' ||
					outer.elements.length < 2 ||
					outer.elements.length !== id.elements.length ||
					!id.elements.every(element => element?.type === 'Identifier')
				) {
					return;
				}

				const last = outer.elements.at(-1);
				if (last?.type !== 'CallExpression') return;

				const tasks = batch(sourceCode, last);
				if (
					tasks === null ||
					tasks.type === 'SpreadElement' ||
					values.shape(tasks) !== 'array'
				) {
					return;
				}
				for (const item of outer.elements) {
					if (item === last) break;
					if (item === null || item.type === 'SpreadElement') return;
					if (item.type === 'CallExpression' && batch(sourceCode, item) !== null) return;
				}
				context.report({ node: last, messageId: 'report' });
			},
		};
	},
});

function batch(
	sourceCode: SourceCode,
	{ optional, callee, arguments: args }: ESTree.CallExpression,
) {
	if (optional || callee.type !== 'MemberExpression' || callee.optional) return null;

	const target = methodTarget(callee);
	return target?.name === 'all' && isBuiltinConstructor(sourceCode, target.object, 'Promise')
		? onlyElement(args)
		: null;
}
