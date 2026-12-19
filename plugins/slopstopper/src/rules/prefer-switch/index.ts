import type { Context, CreateRule, ESTree } from '@oxlint/plugins';

import { isCaseLiteral } from '#ast/case-comparand.ts';
import { DecisionIndex, type SwitchDecision } from '#ast/decisions.ts';

import { switchRewrite } from './rewrite.ts';

/**
 * Reports the equality decisions of two or more distinct case values (see `DecisionIndex`), which read better as a
 * switch statement. Decisions whose branches contain an unlabeled `break` are skipped because the `break` would target
 * the new switch statement instead of the enclosing loop. The rewrite (see `switchRewrite`) is a fix when nothing can
 * change the discriminant between the tests. Decisions that join independently executing branches require a stable
 * local binding and offer no rewrite if the binding may change.
 */
export const PREFER_SWITCH = {
	meta: {
		type: 'suggestion',
		fixable: 'code',
		hasSuggestions: true,
		docs: {
			description: 'Prefer a `switch` when branches select results by the same value.',
		},
		messages: {
			'switch-expression':
				'Extract a function that switches on `{{discriminant}}` and returns each selected result. Preserve evaluation order and the fallback.',
			'switch-membership':
				'Use a single switch on `{{discriminant}}` with stacked cases for each group. Preserve collection initialization, membership semantics, and any extra conditions.',
			preferSwitch:
				'Use a `switch` on `{{discriminant}}` instead of this `if` chain. Only a final `else` or the exit of a trailing guard becomes `default`.',
			preferSwitchMayChange:
				'Use a `switch` on `{{discriminant}}` instead of this `if` chain, but first check for getters, writes, or case expressions whose evaluation must be preserved. Suppress this diagnostic if repeated evaluation is intentional.',
			preferSwitchConditionalElse:
				'Use a `switch` on `{{discriminant}}` instead of this `if` chain. The final `else` must also run when the extra condition of a case fails, so restructure the chain by hand.',
			preferSwitchCheckCases:
				'Use a `switch` on `{{discriminant}}` if its value stays the same and the cases have distinct, stable values.',
			rewriteAsSwitch: 'Rewrite the chain as a `switch` on `{{discriminant}}`.',
		},
		schema: [],
	},
	create(context, decisions = new DecisionIndex(context.sourceCode)) {
		const breaking = new Set<ESTree.Node>();
		return {
			...decisions.visitor(),
			'Program:exit'() {
				for (const decision of decisions.switches) {
					if (!decision.members.some(member => breaking.has(member))) {
						reportDecision(context, decision, decisions);
					}
				}
			},
			ConditionalExpression(node) {
				const discriminant = decisions.conditional(node);
				if (discriminant === null) return;

				const { parent } = node;
				if (
					parent.type === 'ConditionalExpression' &&
					parent.alternate === node &&
					decisions.conditional(parent) !== null
				) {
					return;
				}
				context.report({
					node: node.test,
					messageId: 'switch-expression',
					data: { discriminant: context.sourceCode.getText(discriminant) },
				});
			},
			BreakStatement(node) {
				if (node.label === null) addBreakingIfs(breaking, node);
			},
		};
	},
} satisfies CreateRule;

/**
 * Reports a decision with its rewrite: a fix when the discriminant is stable, and a suggestion for a discriminant
 * that may change in an `else if` or early-exit chain, or for a complement. A final `else` after a case with an extra
 * condition gets no rewrite, because the `else` would have to run in that case too.
 */
function reportDecision(context: Context, decision: SwitchDecision, decisions: DecisionIndex) {
	const { sourceCode } = context;
	const { head, ending, branches } = decision;
	const discriminant = sourceCode.getText(decision.discriminant);
	const loc = { start: head.loc.start, end: head.consequent.loc.start };

	if (decision.hasMembership) {
		context.report({ loc, messageId: 'switch-membership', data: { discriminant } });
		return;
	}
	if (ending.kind === 'else' && decision.hasGuard) {
		context.report({ loc, messageId: 'preferSwitchConditionalElse', data: { discriminant } });
		return;
	}

	const stable = decisions.isStable(decision.discriminant);
	const rewrite =
		decision.hasIndependentBranches && !stable ? null : switchRewrite(sourceCode, decision);

	if (
		ending.kind !== 'complement' &&
		stable &&
		((!decision.hasIndependentBranches && !decision.hasGuard) ||
			branches.every(({ comparands }) =>
				comparands.every(comparand => isCaseLiteral(comparand)),
			))
	) {
		context.report({
			loc,
			messageId: 'preferSwitch',
			data: { discriminant },
			fix: fixer =>
				rewrite === null ? null : fixer.replaceTextRange(rewrite.range, rewrite.text),
		});
		return;
	}
	context.report({
		loc,
		messageId: decision.hasIndependentBranches
			? 'preferSwitchCheckCases'
			: 'preferSwitchMayChange',
		data: { discriminant },
		suggest:
			rewrite === null
				? null
				: [
						{
							messageId: 'rewriteAsSwitch',
							data: { discriminant },
							fix: fixer => fixer.replaceTextRange(rewrite.range, rewrite.text),
						},
					],
	});
}

/**
 * Adds every `if` statement that holds an unlabeled `break`, up to the statement the `break` targets. An unlabeled
 * `break` in an `if` test sits inside a loop within that test, so the walk stops at that loop before reaching the `if`.
 */
function addBreakingIfs(breaking: Set<ESTree.Node>, statement: ESTree.BreakStatement) {
	let { parent } = statement;
	while (!isBreakTarget(parent.type) && parent.type !== 'Program') {
		if (parent.type === 'IfStatement') breaking.add(parent);
		({ parent } = parent);
	}
}

/** Whether a node type is a statement that an unlabeled `break` targets. Inside a `switch`, such a `break` would target the `switch` instead. */
function isBreakTarget(type: ESTree.Node['type']) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only a few of the several hundred node types matter, so `default` covers the rest.
	switch (type) {
		case 'WhileStatement':
		case 'DoWhileStatement':
		case 'ForStatement':
		case 'ForInStatement':
		case 'ForOfStatement':
		case 'SwitchStatement':
			return true;
		default:
			return false;
	}
}
