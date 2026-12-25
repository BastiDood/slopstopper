import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { PREFER_SCALAR_CONSTANTS } from './index.ts';

const SPLIT = [{ messageId: 'split' }];

OXLINT_RULE_TESTER.run('prefer-scalar-constants', PREFER_SCALAR_CONSTANTS, {
	valid: [
		// The object is used as a whole.
		'const OPTIONS = { limit: 3 }; run(OPTIONS); use(OPTIONS.limit);',
		'const OPTIONS = { limit: 3 }; const copy = { ...OPTIONS };',
		'const DOT = { filled: "a", empty: "b" }; const draw = kind => DOT[kind];',
		'const DOT = { filled: "a" }; type Dot = typeof DOT; use(DOT.filled);',
		'const OPTIONS = { limit: 3 }; export default OPTIONS;',
		'export const OPTIONS = { limit: 3 }; run(OPTIONS);',
		// The object changes.
		'const STATE = { count: 0 }; STATE.count = 1; use(STATE.count);',
		'const STATE = { count: 0 }; ++STATE.count;',
		'const STATE = { count: 0 }; [STATE.count] = [1];',
		'const STATE = { count: 0 }; ({ next: STATE.count } = read());',
		// A field is no scalar constant, or is inherited.
		'const OPTIONS = { limit: read() }; use(OPTIONS.limit);',
		'const OPTIONS = { sizes: [1] }; use(OPTIONS.sizes);',
		'const OPTIONS = { limit: 3 }; use(OPTIONS.toString);',
		'function run() { const options = { limit: 3 }; return options.limit; }',
		'const EMPTY = {}; use(EMPTY.x);',
	],
	invalid: [
		{
			code: 'const DOT = { filled: "a", halfEmpty: "b" } as const;\nconst draw = done => done ? DOT.filled : DOT["halfEmpty"];',
			output: 'const DOT_FILLED = "a";\nconst DOT_HALF_EMPTY = "b";\nconst draw = done => done ? DOT_FILLED : DOT_HALF_EMPTY;',
			errors: SPLIT,
		},
		{
			code: 'const retryOptions = { limit: -1 }; const next = { limit: retryOptions.limit };',
			output: 'const RETRY_OPTIONS_LIMIT = -1; const next = { limit: RETRY_OPTIONS_LIMIT };',
			errors: SPLIT,
		},
		// A rewrite would lose a type check or a comment, or reuse a name.
		{ code: 'const A: T = { x: 1 }; use(A.x);', output: null, errors: SPLIT },
		{ code: 'const A = { x: 1 } satisfies T; use(A.x);', output: null, errors: SPLIT },
		{ code: 'const A = { /* one */ x: 1 }; use(A.x);', output: null, errors: SPLIT },
		{ code: 'const A = { x: 1 }; const A_X = read(); use(A.x);', output: null, errors: SPLIT },
		{ code: 'const A = { x: 1 }; const f = A_X => A.x;', output: null, errors: SPLIT },
		{ code: 'const A = { xY: 1, x_y: 2 }; use(A.xY);', output: null, errors: SPLIT },
		{
			code: 'export const LIMITS = { low: 1, high: 2 }; use(LIMITS.low);',
			output: null,
			errors: [
				{
					messageId: 'exported',
					suggestions: [
						{
							messageId: 'rewrite',
							output: 'export const LIMITS_LOW = 1;\nexport const LIMITS_HIGH = 2; use(LIMITS_LOW);',
						},
					],
				},
			],
		},
		{
			code: 'const LIMITS = { low: 1 }; export { LIMITS };',
			output: null,
			errors: [{ messageId: 'exported' }],
		},
	],
});

UNTYPED_RULE_TESTER.run('prefer-scalar-constants', eslintRule(PREFER_SCALAR_CONSTANTS), {
	valid: ['const OPTIONS = { limit: 3 }; run(OPTIONS);'],
	invalid: [
		{
			code: 'const OPTIONS = { limit: 3 }; run(OPTIONS.limit);',
			output: 'const OPTIONS_LIMIT = 3; run(OPTIONS_LIMIT);',
			errors: SPLIT,
		},
	],
});
