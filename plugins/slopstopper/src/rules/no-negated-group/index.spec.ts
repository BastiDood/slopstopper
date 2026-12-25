import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_NEGATED_GROUP } from './index.ts';

const ERRORS = [{ messageId: 'noNegatedGroup' }];

OXLINT_RULE_TESTER.run('no-negated-group', NO_NEGATED_GROUP, {
	valid: [
		// `prefer-de-morgan` produces a negated `===` run on the way to `prefer-switch-lookup`.
		'const v = !(x === 1 || x === 2);',
		// `no-negated-condition` swaps the branches of an `if`-`else` instead.
		'if (!(a && b)) {} else {}',
		// Distributing would leave two `!(condition)`, which read worse than the one around the group.
		"const v = !(x instanceof A && 'k' in x);",
	],
	invalid: [
		{ code: 'if (!(a && b)) {}', output: 'if (!a || !b) {}', errors: ERRORS },
		// `!x` loses its `!`, an equality flips, and any other operand gets a `!`.
		{
			code: 'if (!(!a || b === c || f())) {}',
			output: 'if (a && b !== c && !f()) {}',
			errors: ERRORS,
		},
		// Outside a condition, `!x` becomes `!!x`, so that the result stays a `boolean`.
		{ code: 'const v = !(!a && b);', output: 'const v = !!a || !b;', errors: ERRORS },
		// A negated comparison is already a `boolean`, so its `!` goes away everywhere.
		{
			code: 'const v = !(a || !(b > c) || !(d === e));',
			output: 'const v = !a && (b > c) && (d === e);',
			errors: ERRORS,
		},
		// `!!` cancels out, so a comparison under it flips instead of keeping a `!`.
		{
			code: 'if (!(a && !!(b === c) && !!!d)) {}',
			output: 'if (!a || (b !== c) || d) {}',
			errors: ERRORS,
		},
		// An `&&` parent binds tighter than the new `||`.
		{ code: 'const v = !(a && b) && c;', output: 'const v = (!a || !b) && c;', errors: ERRORS },
		// A nested group with the same operator joins the chain and keeps its parentheses.
		{
			code: 'while (!(a && (b && c))) {}',
			output: 'while (!a || (!b || !c)) {}',
			errors: ERRORS,
		},
		// Without type information, a relational comparison keeps its `!` in the fix and flips only in the suggestion.
		{
			code: 'const v = !(a > b && c);',
			output: 'const v = !(a > b) || !c;',
			errors: flipping('const v = a <= b || !c;'),
		},
		// Only the flips leave at most one `!(condition)`, so the suggestion is the only rewrite.
		{
			code: 'const v = !(a > b && a < k);',
			output: null,
			errors: flipping('const v = a <= b || a >= k;'),
		},
		// A nested group that stays negated counts as one `!(condition)`.
		{
			code: 'if (!(a && (b instanceof C || d instanceof E))) {}',
			output: 'if (!a || !(b instanceof C || d instanceof E)) {}',
			errors: ERRORS,
		},
		// The rewrite would drop the comment between the parentheses and the group.
		{ code: 'if (!(/* keep */ a && b)) {}', output: null, errors: ERRORS },
	],
});

/** The error of a group whose suggestion flips every relational comparison. */
function flipping(output: string) {
	return [
		{ messageId: 'noNegatedGroup', suggestions: [{ messageId: 'flipRelational', output }] },
	];
}

UNTYPED_RULE_TESTER.run('no-negated-group', eslintRule(NO_NEGATED_GROUP), {
	valid: [],
	invalid: [{ code: 'if (!(a || b)) {}', output: 'if (!a && !b) {}', errors: ERRORS }],
});
