import type { ESTree, Visitor } from '@oxlint/plugins';

import { memberKey } from '#ast/discriminant.ts';

/** The nodes of a file that can narrow a value again or that can change it. Each list is in source order. */
export class Trace {
	/** Comparisons, `x!`, `x?.y`, and `x ?? y`. */
	readonly checks: ESTree.Expression[] = [];
	/** Assignments, calls, and suspensions, including `for await`. */
	readonly effects: ESTree.Node[] = [];
	/** The outermost `&&` and `||` expressions. */
	readonly chains: ESTree.LogicalExpression[] = [];
	/** The accesses to `this`, by the static key of the property. */
	readonly members = new Map<string, ESTree.MemberExpression[]>();

	visitor() {
		const { checks, effects, chains, members } = this;
		return {
			BinaryExpression: node => void checks.push(node),
			TSNonNullExpression: node => void checks.push(node),
			LogicalExpression(node) {
				if (node.operator === '??') checks.push(node);
				else if (node.parent.type !== 'LogicalExpression') chains.push(node);
			},
			MemberExpression(node) {
				if (node.optional) checks.push(node);
				if (node.object.type !== 'ThisExpression') return;

				const key = memberKey(node);
				if (key === null) return;

				const known = members.get(key);
				if (typeof known === 'undefined') members.set(key, [node]);
				else known.push(node);
			},
			CallExpression(node) {
				if (node.optional) checks.push(node);
				effects.push(node);
			},
			AssignmentExpression: node => void effects.push(node),
			UpdateExpression: node => void effects.push(node),
			AwaitExpression: node => void effects.push(node),
			YieldExpression: node => void effects.push(node),
			ForOfStatement(node) {
				if (node.await) effects.push(node);
			},
		} satisfies Visitor;
	}
}
