import { eslintRule, TYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';

import { NO_ARRAY_INDEXING } from './index.ts';

TYPED_RULE_TESTER.run('no-array-indexing', eslintRule(NO_ARRAY_INDEXING), {
	valid: [
		'declare function pair(): readonly [string,number]; const name = pair()[0];',
		'function f(xs: number[], i: number) { return xs.at(i); }',
		'function f(xs: string[], i: number) { return xs[i + 1]; }',
		'declare function index(): 0; const xs = [1]; const first = xs[index()];',
		'function search(vertices: string[], middle: number) {return vertices[middle];}',
		'function f(xs: string[]) { return xs[xs.length - 1 - 1]; }',
		'function f(xs: number[] | string) { return xs[0]; }',
		'function f(xs: ArrayLike<string>, dict: Record<number, string>) { return xs[0] ?? dict[0]; }',
		'function f(xs: any, key: keyof string[], values: string[]) { return xs[0] ?? values[key]; }',
		'function f(xs: number[], i: -2) { return xs.at(i); }',

		{
			code: 'declare function load(): readonly number[]; use(load().filter(x => x > 0)[0], load().filter(x => x > 0).at(0));',
		},
		{
			code: 'declare const tools: { query: readonly [string, number] } | undefined; use(tools?.query[0]);',
		},
	],
	invalid: [
		{
			code: 'declare function pair(): readonly [string, number]; pair()[0];',
			errors: [{ messageId: 'inlineTuple', data: { index: '0' } }],
		},
		{
			code: 'function f(xs: readonly [string] | [string, string]) { return xs[0]; }',
			errors: [{ messageId: 'inlineTuple', data: { index: '0' } }],
		},

		{
			code: 'declare function pair(): readonly [string,number]; const name = pair().at(0);',
			errors: [
				{
					messageId: 'tuple',
					suggestions: [
						{
							messageId: 'bind',
							output: 'declare function pair(): readonly [string,number]; const [name] = pair();',
						},
					],
				},
			],
		},
		{
			code: 'function f(xs: number[]) { const first=0; return xs[first]; }',
			errors: [{ messageId: 'destructure' }],
		},
		{
			code: "const xs = [1]; use(xs[-1], xs?.['-2']);",
			errors: [
				{ messageId: 'negative', data: { index: '-1' } },
				{ messageId: 'negative', data: { index: '-2' } },
			],
		},

		{
			code: 'declare const matrix: number[][]; use(matrix[0]?.[1]);',
			errors: [{ messageId: 'destructure' }, { messageId: 'destructure' }],
		},
		{
			code: 'declare function load(): readonly string[]; use(load()[0]);',
			errors: [{ messageId: 'destructure' }],
		},
		{
			code: 'function f(input: { items?: number[] }) { return input.items?.at(0); }',
			errors: [{ messageId: 'destructure' }],
		},
		{
			code: 'function f<T extends readonly string[]>(xs: T) { return xs[0]; }',
			errors: [{ messageId: 'destructure' }],
		},
		{
			code: 'function f(xs: string[] | [string]) { return xs[0]; }',
			errors: [{ messageId: 'destructure' }],
		},

		{
			code: 'declare const tools: { query: readonly [string, number] }; use(tools.query[0]);',
			errors: [{ messageId: 'inlineTuple', data: { index: '0' } }],
		},
		{
			code: 'declare function load(): readonly number[]; use(load().filter(x => x > 0)[1], load().filter(x => x > 0).at(1));',
			errors: [{ messageId: 'destructure' }, { messageId: 'destructure' }],
		},
	],
});
