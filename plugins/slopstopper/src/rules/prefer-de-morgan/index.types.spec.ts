import { eslintRule, TYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';

import { PREFER_DE_MORGAN } from './index.ts';

const RULE = eslintRule(PREFER_DE_MORGAN);

TYPED_RULE_TESTER.run('prefer-de-morgan', RULE, {
	valid: [],
	invalid: [
		// Two strings compare without `NaN`, so the fix flips `a > b`, which tips the count.
		{
			code: 'declare const a: string, b: string, c: boolean, d: boolean; const v = !c && !d && a > b ? 1 : 2;',
			output: 'declare const a: string, b: string, c: boolean, d: boolean; const v = !(c || d || a <= b) ? 1 : 2;',
			errors: [{ messageId: 'preferDeMorgan', data: { before: 2, after: 1 } }],
		},
		// Two numbers can be `NaN`, so only the suggestion flips.
		{
			code: 'declare const a: number, b: number, c: boolean, d: boolean; const v = !c && !d && a > b ? 1 : 2;',
			output: null,
			errors: [
				{
					messageId: 'preferDeMorgan',
					data: { before: 2, after: 1 },
					suggestions: [
						{
							messageId: 'flipRelational',
							output: 'declare const a: number, b: number, c: boolean, d: boolean; const v = !(c || d || a <= b) ? 1 : 2;',
						},
					],
				},
			],
		},
	],
});
