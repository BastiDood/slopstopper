import type { Context, CreateRule, ESTree, Range, SourceCode } from '@oxlint/plugins';

import { AssertionError } from '#assert.ts';
import { isBound } from '#ast/bindings.ts';
import { DecisionIndex, type SplitDecision } from '#ast/decisions.ts';
import { unwrap } from '#ast/discriminant.ts';
import { indentation } from '#ast/layout.ts';
import { splitLeading } from '#ast/logical-operands.ts';
import { identifierName } from '#ast/property-keys.ts';
import { dropsComment } from '#ast/ranges.ts';

/**
 * Reports two adjacent `if` statements without `else` whose tests split on one condition: one test holds a condition
 * `C` (as the whole test or as a top-level `&&` operand), and the other holds its negation, `!C` or the inverse
 * equality comparison. The fix merges them into `if (C) { a(); } else { b(); }` when nothing can change `C` between the tests
 * and both tests start with the split, so the merge evaluates the same operands. When the first `if` may change `C`, a
 * suggestion snapshots `C` into a `const` before merging.
 */
export const MERGE_EXCLUSIVE_BRANCHES = {
	meta: {
		type: 'suggestion',
		fixable: 'code',
		hasSuggestions: true,
		docs: {
			description:
				'Merge adjacent `if` statements that split on one condition into one `if`-`else` statement.',
		},
		messages: {
			exclusiveBranches:
				'These `if` statements are mutually exclusive on `{{condition}}`. Merge them into one `if ({{condition}}) { a(); } else { b(); }` so the split reads as one decision.',
			exclusiveBranchesMayChange:
				'These `if` statements look mutually exclusive on `{{condition}}`, but repeated reads can differ or have effects. Check for getters and writes before taking a snapshot. Suppress this diagnostic if both evaluations are intentional.',
			snapshotCondition:
				'Snapshot `{{condition}}` into `const {{name}}` and merge the branches on it.',
		},
		schema: [],
	},
	create(context, decisions = new DecisionIndex(context.sourceCode)) {
		return {
			...decisions.visitor(),
			'Program:exit'() {
				for (const decision of decisions.splits) {
					reportSplit(context, decision, decisions.isStable(decision.condition));
				}
			},
		};
	},
} satisfies CreateRule;

/** Reports a split: with a fix when nothing can change the condition, and otherwise with a suggestion that snapshots it. */
function reportSplit(context: Context, split: SplitDecision, stable: boolean) {
	const { sourceCode } = context;
	const { first, second } = split;
	const condition = sourceCode.getText(split.condition);
	const target = unwrap(split.condition);
	if (stable) {
		context.report({
			node: first,
			messageId: 'exclusiveBranches',
			data: { condition },
			fix(fixer) {
				const text = merge(sourceCode, split, condition);
				return text === null
					? null
					: fixer.replaceTextRange([first.range[0], second.range[1]], text);
			},
		});
		return;
	}

	const name = snapshotName(sourceCode, first, target);
	const merged = name === null ? null : merge(sourceCode, split, name);
	context.report({
		node: first,
		messageId: 'exclusiveBranchesMayChange',
		data: { condition },
		suggest:
			name === null || merged === null
				? null
				: [
						{
							messageId: 'snapshotCondition',
							data: { condition, name },
							fix: fixer =>
								fixer.replaceTextRange(
									[first.range[0], second.range[1]],
									`const ${name} = ${condition};\n${indentation(sourceCode, first)}${merged}`,
								),
						},
					],
	});
}

/**
 * The merged `if (<condition>) { a(); } else { b(); }` statement, with the branch that holds the condition first. Returns `null`
 * unless both tests start with the split, so that the merge skips no operand that the original tests evaluate before
 * it, or when a comment would be dropped. Comments between the statements stay before the `else`.
 */
function merge(
	sourceCode: SourceCode,
	{ first, second, condition: test, negation }: SplitDecision,
	condition: string,
) {
	const isPositiveFirst = test.range[1] <= first.range[1];
	let yes: ESTree.IfStatement;
	let no: ESTree.IfStatement;
	if (isPositiveFirst) {
		yes = first;
		no = second;
	} else {
		yes = second;
		no = first;
	}

	const positive = branch(sourceCode, yes, test);
	const negative = branch(sourceCode, no, negation);
	const { consequent } = yes;
	if (positive === null || negative === null) return null;

	const block =
		positive.hasRest || consequent.type !== 'BlockStatement'
			? `{ ${positive.text} }`
			: positive.text;

	const separator = sourceCode.commentsExistBetween(first, second)
		? sourceCode.text.slice(first.range[1], second.range[0])
		: ' ';

	return `if (${condition}) ${block}${separator}else ${negative.text}`;
}

/**
 * The text that one `if` statement leaves for its branch of the merged statement: the consequent alone, or
 * `if (<rest>) <consequent>` when the test has further `&&` operands after the split. Returns `null` when the split
 * does not lead the test (see `splitLeading`) or when a comment lies in the dropped text, which is everything before
 * the consequent except the rest of the test.
 */
function branch(
	sourceCode: SourceCode,
	{ test, consequent, range }: ESTree.IfStatement,
	split: ESTree.Expression,
) {
	const body = sourceCode.getText(consequent);

	if (test === split) {
		return dropsComment(sourceCode, { range, kept: [consequent.range] })
			? null
			: { text: body, hasRest: false };
	}

	if (test.type !== 'LogicalExpression') {
		throw new AssertionError('a split that is not the whole test is a top-level `&&` operand');
	}

	const rest = splitLeading(sourceCode, test);
	if (rest?.leading !== split) return null;

	const kept = [[rest.start, test.range[1]], consequent.range] satisfies Range[];
	return dropsComment(sourceCode, { range, kept })
		? null
		: { text: `if (${rest.text}) ${body}`, hasRest: true };
}

/**
 * The `const` name that snapshots a condition: the name of a member condition's identifier or private name property.
 * Returns `null` for other conditions, such as identifiers and comparisons, and when the name clashes with a binding or
 * a global that the scope of the `first` statement reads. Expects the condition without wrappers (see `unwrap`).
 */
function snapshotName(
	sourceCode: SourceCode,
	first: ESTree.IfStatement,
	target: ESTree.Expression,
) {
	if (target.type !== 'MemberExpression') return null;

	const name = identifierName(target.property, target.computed);
	return name === null || isBound(sourceCode.getScope(first), name) ? null : name;
}
