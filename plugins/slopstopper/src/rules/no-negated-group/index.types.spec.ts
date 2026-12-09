import { eslintRule, TYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';

import { NO_NEGATED_GROUP } from './index.ts';

const RULE = eslintRule(NO_NEGATED_GROUP);

TYPED_RULE_TESTER.run('no-negated-group', RULE, {
	valid: [],
	invalid: [
		// Two strings compare without `NaN`, so the fix flips the comparison and no suggestion differs from it.
		{
			code: 'declare const a: string, b: string, c: boolean; const v = !(a > b && c);',
			output: 'declare const a: string, b: string, c: boolean; const v = a <= b || !c;',
			errors: [{ messageId: 'noNegatedGroup' }],
		},
		// So do two bigints, which makes the group distributable at all.
		{
			code: 'declare const a: bigint, b: bigint, k: bigint; const v = !(a > b && a < k);',
			output: 'declare const a: bigint, b: bigint, k: bigint; const v = a <= b || a >= k;',
			errors: [{ messageId: 'noNegatedGroup' }],
		},
		// Two numbers can be `NaN`, so only the suggestion flips.
		{
			code: 'declare const a: number, b: number, k: number; const v = !(a > b && a < k);',
			output: null,
			errors: [
				{
					messageId: 'noNegatedGroup',
					suggestions: [
						{
							messageId: 'flipRelational',
							output: 'declare const a: number, b: number, k: number; const v = a <= b || a >= k;',
						},
					],
				},
			],
		},
		// `undefined` converts to `NaN`, so a string that can be `undefined` flips only in the suggestion.
		{
			code: 'declare const a: string | undefined, b: string, c: boolean; const v = !(a > b && c);',
			output: 'declare const a: string | undefined, b: string, c: boolean; const v = !(a > b) || !c;',
			errors: [
				{
					messageId: 'noNegatedGroup',
					suggestions: [
						{
							messageId: 'flipRelational',
							output: 'declare const a: string | undefined, b: string, c: boolean; const v = a <= b || !c;',
						},
					],
				},
			],
		},
	],
});
