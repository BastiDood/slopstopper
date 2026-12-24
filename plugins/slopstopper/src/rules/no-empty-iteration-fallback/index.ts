import type { CreateRule, ESTree, SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { constReads } from '#ast/bindings.ts';
import { returnedCallback } from '#ast/functions.ts';
import { callbackCall, methodName } from '#ast/known-arrays.ts';
import { messageLabel } from '#ast/labels.ts';
import { isEmptyArray } from '#ast/literals.ts';
import { outermostUse, outermostWrapper } from '#ast/members.ts';
import { isSvelteComponent } from '#ast/svelte.ts';

export const NO_EMPTY_ITERATION_FALLBACK = {
	meta: {
		type: 'suggestion',
		docs: {
			description:
				'Disallow empty arrays used to skip iteration or discard elements in `.flatMap`.',
		},
		messages: {
			flatMapFallback:
				'Returning `[]` from `.flatMap` discards an element. Avoid temporary arrays by using `.reduce` with an explicit `if` to push matching results into one accumulator.',
			iterationFallback:
				'`{{fallback}}` supplies an empty array to the iteration when `{{value}}` is missing. Evaluate `{{value}}` once and use an explicit `if` guard before iterating.',
		},
		schema: [],
	},
	create(context, claimed?: WeakSet<ESTree.Node>) {
		const { filename, sourceCode } = context;
		// Component templates may read bindings outside the script's scope analysis.
		const followsConsts = !isSvelteComponent(filename) && !filename.endsWith('.astro');

		const reported = new WeakSet<ESTree.Node>();
		return {
			ArrayExpression(node) {
				if (!isEmptyArray(node)) return;

				const use = outermostWrapper(node);
				const fallback = use.parent;
				if (
					fallback.type === 'LogicalExpression' &&
					fallback.operator === '??' &&
					fallback.right === use &&
					isIterationSource(useOf(fallback))
				) {
					claimed?.add(fallback);
					context.report({
						node: fallback,
						messageId: 'iterationFallback',
						data: {
							fallback: messageLabel(sourceCode.getText(fallback)),
							value: messageLabel(sourceCode.getText(fallback.left)),
						},
					});
					return;
				}

				const empty = useOf(node);
				let result = empty;
				for (
					let branch = resultBranch(result);
					branch !== null;
					branch = resultBranch(result)
				) {
					result = useOf(branch);
				}

				const callback = returnedCallback(result);
				if (
					callback === null ||
					reported.has(callback) ||
					callbackCall(callback, 'flatMap') === null
				) {
					return;
				}
				reported.add(callback);
				context.report({ node: empty, messageId: 'flatMapFallback' });
			},
		};
		function useOf(expression: ESTree.Expression) {
			const wrapper = outermostWrapper(expression);
			return followsConsts ? followConstReads(sourceCode, wrapper) : wrapper;
		}
	},
} satisfies CreateRule;

/** Only value-producing branches can pass the empty array through to the callback result. */
function resultBranch(use: ESTree.Node) {
	const { parent } = use;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only conditional and logical branches propagate the result here.
	switch (parent?.type) {
		case 'ConditionalExpression':
			return parent.test === use ? null : parent;
		case 'LogicalExpression':
			return parent.right === use ? parent : null;
		default:
			return null;
	}
}

/** Whether an expression supplies the iterable of a loop or the receiver of a callback-taking array method. */
function isIterationSource(expression: ESTree.Node) {
	const { parent } = expression;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only loops and method receivers are iteration sources.
	switch (parent?.type) {
		case 'ForOfStatement':
			return parent.right === expression;
		case 'MemberExpression': {
			if (parent.object !== expression) return false;

			const member = outermostWrapper(parent);
			const call = member.parent;
			if (call.type !== 'CallExpression' || call.callee !== member) return false;

			const name = methodName(member);
			return name !== null && isIterationMethod(name);
		}
		default:
			return false;
	}
}

function isIterationMethod(name: string) {
	switch (name) {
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

/** Follows local, non-exported `const` initializers to their sole uses, through TypeScript assertions. */
function followConstReads(sourceCode: SourceCode, expression: ESTree.Expression) {
	let use: ESTree.Node = expression;
	while (use.parent?.type === 'VariableDeclarator' && use.parent.init === use) {
		const binding = constReads(sourceCode, use.parent);
		if (binding === null || binding.exported) break;

		const read = onlyElement(binding.reads);
		if (read === null || !read.isReadOnly()) break;

		// A self-reference in another branch must not lead back to the same initializer.
		const [readStart] = read.identifier.range;
		const [, end] = use.range;
		if (readStart < end) break;
		use = outermostUse(read.identifier);
	}
	return use;
}
