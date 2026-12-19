import { defineRule, type ESTree, type SourceCode } from '@oxlint/plugins';

import {
	deMorganChain,
	distributedWrappers,
	distributeNegation,
	isSwappableTest,
	negate,
	negatedForm,
	type NegatedFormOf,
	negationOf,
	openingParenthesis,
	readsTruthiness,
} from '#ast/negation.ts';
import { dropsComment } from '#ast/ranges.ts';
import { flipSuggestions } from '#ast/relational-flips.ts';

/**
 * Reports a `!` applied to an `&&` or `||` group, as in `!(a && b)`, and distributes it with De Morgan's law into
 * `!a || !b`. The rule leaves two forms to `prefer-de-morgan`, which produces them on purpose: the whole test of a
 * ternary or of an `if` whose `else` is no `else if`, where `no-negated-condition` swaps the branches instead, and a
 * negated `===` run of one discriminant, which `prefer-switch-lookup` extracts into a named function. It also leaves a
 * group whose distribution would put several `!(condition)` around its operands (see `distributableGroup`).
 *
 * The fix flips a relational comparison only where the type checker proves it free of `NaN` (see `provenForm`). A
 * suggestion flips every relational comparison (see `negatedForm`). It is the only rewrite when only those flips make
 * the group distributable.
 */
export const NO_NEGATED_GROUP = defineRule({
	meta: {
		type: 'suggestion',
		fixable: 'code',
		hasSuggestions: true,
		docs: {
			description:
				"Prefer distributing a negation over a logical group with De Morgan's law.",
		},
		messages: {
			noNegatedGroup:
				'Distribute this negation over the group, or invert the condition into an early return when it guards one.',
			flipRelational:
				'Distribute and flip `!(a > b)` to `a <= b`. This needs a total order, which `NaN` lacks: `NaN > b` and `NaN <= b` are both `false`. Suppress if the operands lack one.',
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		const negation = negationOf(sourceCode);
		const suggested = { ...negation, formOf: negatedForm };

		return {
			UnaryExpression(node) {
				const { operator, argument } = node;
				if (operator !== '!' || isSwappableTest(node)) return;

				const group = deMorganChain(negation.isCaseComparand, argument);
				if (group === null) return;

				// Flipping every relational comparison leaves the fewest `!(condition)`, and needs no type information.
				const flippedWrappers = distributedWrappers(suggested, group);
				if (flippedWrappers > 1) return;

				if (dropsComment(sourceCode, { range: node.range, kept: [group.range] })) {
					context.report({ node, messageId: 'noNegatedGroup' });
					return;
				}

				const flipped = rewrittenText(sourceCode, negatedForm, node, group);
				const fixedWrappers = distributedWrappers(negation, group);
				if (fixedWrappers > 1) {
					context.report({
						node,
						messageId: 'noNegatedGroup',
						suggest: flipSuggestions(node, null, flipped),
					});
					return;
				}

				// The rewrite edits only the top-level operands, and an unproven relational one adds one `!(condition)`. So equal counts leave the same text.
				const fixed =
					fixedWrappers === flippedWrappers
						? flipped
						: rewrittenText(sourceCode, negation.formOf, node, group);
				context.report({
					node,
					messageId: 'noNegatedGroup',
					fix: fixer => fixer.replaceText(node, fixed),
					suggest: flipSuggestions(node, fixed, flipped),
				});
			},
		};
	},
});

/**
 * The text that replaces a negated group: the group with its negation distributed by `negate` in the forms that
 * `formOf` picks, in parentheses when its position binds tighter than the result.
 */
function rewrittenText(
	sourceCode: SourceCode,
	formOf: NegatedFormOf,
	node: ESTree.UnaryExpression,
	group: ESTree.LogicalExpression,
) {
	const truthiness = readsTruthiness(node);
	const text = distributeNegation(sourceCode, group, operand =>
		negate(sourceCode, formOf, truthiness, operand),
	);
	const needsParentheses =
		openingParenthesis(sourceCode, node) === null &&
		bindsTighter(node, group.operator === '&&' ? '||' : '&&');
	return needsParentheses ? `(${text})` : text;
}

/**
 * Whether the parent of an unparenthesized `!` binds tighter than a chain of `operator` that replaces it. Any other
 * parent holds the `!` in a position that accepts a logical chain, such as a call argument or a computed key.
 */
function bindsTighter({ parent }: ESTree.UnaryExpression, operator: '&&' | '||') {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only operators that bind tighter than a logical chain can hold an unparenthesized `!` as an operand, so `default` covers the rest.
	switch (parent.type) {
		case 'LogicalExpression':
			return logicalBindsTighter(parent.operator, operator);
		case 'UnaryExpression':
		case 'AwaitExpression':
		case 'BinaryExpression':
		case 'TSAsExpression':
		case 'TSSatisfiesExpression':
		case 'TSTypeAssertion':
			return true;
		default:
			return false;
	}
}

function logicalBindsTighter(parent: ESTree.LogicalOperator, operator: '&&' | '||') {
	switch (parent) {
		case '??':
			return true;
		case '&&':
			return operator === '||';
		case '||':
			return false;
	}
}
