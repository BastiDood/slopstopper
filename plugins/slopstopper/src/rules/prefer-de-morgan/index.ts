import { defineRule, type ESTree, type SourceCode } from '@oxlint/plugins';

import { type CaseComparand, isCaseChain } from '#ast/discriminant.ts';
import { logicalOperands } from '#ast/logical-operands.ts';
import {
	distributeNegation,
	isNegated,
	isSwappableTest,
	negate,
	negatedForm,
	type NegatedFormOf,
	negationOf,
	negationsAfter,
} from '#ast/negation.ts';
import { flipSuggestions } from '#ast/relational-flips.ts';

/**
 * Reports an `&&` or `||` chain whose negated operands (`!x`, `!==`, `!=`) outnumber what De Morgan's law leaves behind:
 * one outer `!` plus one negation per operand whose negation still negates (see `negationsAfter`). The rule reports
 * only where another rule removes the outer `!`: the whole test of an `if`-`else` or a ternary, which
 * `no-negated-condition` flips, and a same-discriminant `!==` chain, whose positive `===` chain `prefer-switch-lookup`
 * extracts into a named function. The rewrite keeps the operand order, so it evaluates the same operands and
 * short-circuits at the same point.
 *
 * The fix flips a relational comparison only where the type checker proves it free of `NaN` (see `provenForm`). A
 * suggestion flips every relational comparison (see `negatedForm`). It is the only rewrite when only those flips
 * reduce the negations.
 */
export const PREFER_DE_MORGAN = defineRule({
	meta: {
		type: 'suggestion',
		fixable: 'code',
		hasSuggestions: true,
		docs: {
			description:
				"Prefer one outer negation over negated operands by applying De Morgan's law to a logical chain.",
		},
		messages: {
			preferDeMorgan:
				"This condition negates {{before}} operands. Apply De Morgan's law to negate the whole condition once instead ({{after}} negations).",
			flipRelational:
				"Apply De Morgan's law and flip `a > b` to `a <= b`. This needs a total order, which `NaN` lacks: `NaN > b` and `NaN <= b` are both `false`. Suppress if the operands lack one.",
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		const { isCaseComparand, formOf } = negationOf(sourceCode);

		return {
			LogicalExpression(node) {
				if (node.operator === '??') return;

				const { parent } = node;
				if (parent.type === 'LogicalExpression' && parent.operator === node.operator) {
					return;
				}

				const operands = logicalOperands(node, node.operator);
				const { length: before } = operands.filter(operand => isNegated(operand));
				// The outer `!` alone matches one negated operand, so only two or more can outnumber what the rewrite leaves.
				if (before < 2) return;

				// Flipping every relational comparison leaves the fewest negations, and needs no type information.
				const flippedAfter = negationsAfter(negatedForm, operands);
				if (flippedAfter >= before || !isAffirmable(node, operands, isCaseComparand)) {
					return;
				}

				const flipped = rewrittenText(sourceCode, negatedForm, node);
				const fixedAfter = negationsAfter(formOf, operands);
				if (fixedAfter >= before) {
					context.report({
						node,
						messageId: 'preferDeMorgan',
						data: { before, after: flippedAfter },
						suggest: flipSuggestions(node, null, flipped),
					});
					return;
				}

				// An unproven relational comparison adds one negation, so equal counts leave the rewrite of every operand the same.
				const fixed =
					fixedAfter === flippedAfter ? flipped : rewrittenText(sourceCode, formOf, node);
				context.report({
					node,
					messageId: 'preferDeMorgan',
					data: { before, after: fixedAfter },
					fix: fixer => fixer.replaceText(node, fixed),
					suggest: flipSuggestions(node, fixed, flipped),
				});
			},
		};
	},
});

/**
 * Whether another rule removes the outer `!` of the rewrite: `no-negated-condition` swaps the branches when the chain is
 * the whole test of a ternary or of an `if` whose `else` is no `else if`, and `prefer-switch-lookup` extracts the positive
 * `===` chain of a same-discriminant `!==` chain into a named function. Both positions also keep the result unchanged:
 * a test only reads the truthiness of the chain, and a chain of comparisons already produces a `boolean`.
 */
function isAffirmable(
	chain: ESTree.LogicalExpression,
	operands: ESTree.Expression[],
	isCaseComparand: CaseComparand,
) {
	return (
		(chain.operator === '&&' && isCaseChain(isCaseComparand, '!==', operands)) ||
		isSwappableTest(chain)
	);
}

/**
 * The text of the chain with one outer `!` and its operands negated by `negate` in the forms that `formOf` picks. Every
 * reported position reads only the truthiness of the chain or holds only comparisons.
 */
function rewrittenText(
	sourceCode: SourceCode,
	formOf: NegatedFormOf,
	chain: ESTree.LogicalExpression,
) {
	const text = distributeNegation(sourceCode, chain, operand =>
		negate(sourceCode, formOf, true, operand),
	);
	return `!(${text})`;
}
