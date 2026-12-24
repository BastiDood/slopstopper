import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_ARRAY_INDEXING } from './index.ts';

OXLINT_RULE_TESTER.run('no-array-indexing', NO_ARRAY_INDEXING, {
	valid: [
		'const xs=[1,2]; const first=xs[0]; let next; next=xs[1];',
		'const xs=[1,2]; xs[0]=xs[1];',
		'function read(xs: [number, string]) { const item = xs[0]; return item; }',
		'const xs=[1,2,3] as const; let item; item=xs[2];',
		'function read(pair: readonly [number, number]) { const end = pair.at(-1); return end; }',
		'function read(xs: number[], i: number) { return xs.at(i); }',
		'const xs = [1]; use(xs[xs.length - 1 - 1]);',
		'function f(xs: number[], key: string) { return xs[+key]; }',
		'function f(xs: string[], i: number, j: number) { return xs[i + j]; }',
		'const xs = [1, 2]; for (let i = 0; i < xs.length; ++i) use(xs[i], xs[i + 1]);',
		'function f(xs: string[], i: number) { return xs[i] ?? xs[other.length - 1]; }',
		'function search(vertices: string[], middle: number) {return vertices[middle];}',
		"function only([item, ...rest]: string[]) { if (typeof item === 'undefined' || rest.length > 0) throw Error(); return item; }",
		'function last(xs: string[]) { return xs.at(-1); }',
		"const xs = [1]; let key = 0; key = 'length'; use(xs[key], xs[1 + 'name'], xs['name' + 1]);",
		'const xs = [1]; use(xs.slice(-1)[0], xs.slice(-2, -1)[0]);',
		'type Cycle = string[] | Cycle; function f(xs: Cycle) { return xs[0]; }',
		// Unicorn/prefer-at owns the matching length subtraction.
		'const xs = [1]; use(xs[xs.length - 1]);',
		"const xs = [1]; use(xs[1.5], xs['01'], xs['-0'], xs[4294967295], xs['length'], xs[Symbol.iterator]);",
		'function read(xs: [number, string]) { const [item] = xs; return item; }',
		'function read(xs?: [number, string]) { const item = xs?.[0]; return item; }',
		'function read(xs: [number, string], i: number) { const item = xs[i]; return item; }',
		'function f(xs: [number, string]) { let item; return item = xs[0]; }',
		'function unknown(xs) { return xs[0]; }',
		'function custom(text: string) { return text.reverse().split()[0]; }',
		"const obj = {0: 'a'}; use(obj[0], 'text'[0], new Uint8Array(1)[0]);",
		'let xs = [1]; xs = source; use(xs[0]);',
		'const a = b; const b = a; use(a[0]);',
		'function f(Array) { return Array.from(source)[0]; }',
		'function f(Object, custom) { return Object.keys(value)[0] ?? custom.split()[0]; }',
		'function f(xs: number[], key: string) { return xs[key]; }',
		'const xs = [1]; xs[0] = 2; xs[0] += 1; ++xs[0]; delete xs[0];',
		'const xs = [1]; [xs[0]] = ys; ({x: xs[0]} = obj); for (xs[0] of ys) {}',
		'const xs = [fn]; xs[0](); xs[0]?.(); xs[0]`tag`;',

		{
			code: 'function read(Map) { const xs = new Map(); for (const entry of xs) use(entry[0]); }',
		},
		{
			code: 'function read(xs: Map<string, string>) { for (const [key, value] of xs) use(value[0]); }',
		},
		{
			code: 'function f(xs: readonly number[]) { return [xs.filter(ok)[0], xs.filter(ok).at(0)]; }',
		},
		"function first(xs: number[]) { return xs.filter(ok)['0']; }",
		{
			code: 'function f(pair: [() => void, number], maybe: [number] | undefined, key: number) { pair[0] = fn; pair[0](); use(maybe?.[0], pair?.at(0), pair[key], pair.at(-1)); }',
		},
	],
	invalid: [
		{
			code: 'function f([a, ...rest]: [number, string, ...string[]]) { return rest[0]; }',
			errors: [{ messageId: 'inlineTuple', data: { index: '0' } }],
		},
		{
			code: 'function read(pair: readonly [number, number]) { const start = pair[0] + 1; return start; }',
			errors: [{ messageId: 'inlineTuple', data: { index: '0' } }],
		},
		{
			code: 'const [a, ...rest]: [number, number] = [1,2]; use(rest[0]);',
			errors: [{ messageId: 'inlineTuple', data: { index: '0' } }],
		},
		{
			code: 'const [a, , ...rest] = [1,2,3] as const; use(rest[0]);',
			errors: [{ messageId: 'inlineTuple', data: { index: '0' } }],
		},
		{
			code: 'function f(xs: [number, number]) { return xs.reverse()[0]; }',
			errors: [{ messageId: 'inlineTuple', data: { index: '0' } }],
		},
		{
			code: 'function read(xs: [number, string]) { const item: number = xs[0]; return item; }',
			errors: [{ messageId: 'inlineTuple', data: { index: '0' } }],
		},
		{
			code: 'const pair = [1, 2] as const; const alias = pair; use(alias[0]);',
			errors: [{ messageId: 'inlineTuple', data: { index: '0' } }],
		},
		{
			code: 'const pair = [1, 2] satisfies [number, number]; use(pair[0]);',
			errors: [{ messageId: 'inlineTuple', data: { index: '0' } }],
		},
		{
			code: 'function pair(...xs: readonly [string, number]) { return xs[1]; }',
			errors: [{ messageId: 'inlineTuple', data: { index: '1' } }],
		},

		{
			code: 'const aliases = new Map<string, number[]>(); for (const [key, uses] of aliases) use(uses[0]);',
			errors: [read(0)],
		},
		{ code: 'const xs=[1]; const first=xs[(0)];', errors: [read(0)] },
		{
			code: 'function read(xs: readonly [number, string]) { let item=xs.at(1); return item; }',
			errors: [{ messageId: 'tuple' }],
		},
		{
			code: "const xs = [1]; use(xs[-1], xs?.['-2']);",
			errors: [
				{ messageId: 'negative', data: { index: '-1' } },
				{ messageId: 'negative', data: { index: '-2' } },
			],
		},

		{
			code: 'function f([a, , ...rest]: [number, number, ...string[]]) { return rest[0]; }',
			errors: [read(0)],
		},
		{
			code: 'function f(xs: string[]) { const [a, ...rest] = [0, ...xs] as const; return rest[0]; }',
			errors: [read(0)],
		},
		{
			code: "const xs = [1]; use(xs.slice(-1)['0'], xs.slice(-3,-1)[0]);",
			errors: [read(0), read(0)],
		},
		{
			code: 'type List<T> = T; function f(xs: List<string[]>, pair: List<[string, string]>) { use(xs[0], pair[0]); }',
			errors: [read(0), { messageId: 'inlineTuple', data: { index: '0' } }],
		},
		{
			code: 'function only(xs: readonly string[]) { return xs.length === 1 ? xs[0] : null; }',
			errors: [read(0)],
		},
		{
			code: "function test(xs: Array<string>) { if (typeof xs[0] !== 'undefined') use(xs[0].length); }",
			errors: [read(0), read(0)],
		},
		{
			code: "type List<T> = ReadonlyArray<T>; function f(xs: List<string> | undefined) { return xs?.['1']; }",
			errors: [read(1)],
		},
		{
			code: 'const xs = [1, 2]; const alias = xs; use(alias[+1], alias[-0], alias[`0`]);',
			errors: [read(1), read(0), read(0)],
		},
		{ code: 'const xs = [1, 2] as const; use(xs.slice()[0]);', errors: [read(0)] },
		{ code: 'function first(...xs) { return xs[0]; }', errors: [read(0)] },
		{ code: 'function f([a, b, ...rest]: number[]) { return rest[0]; }', errors: [read(0)] },
		{ code: 'const [a, , ...rest] = [1,2,3]; use(rest[0]);', errors: [read(0)] },
		{ code: 'let xs = [1,2]; use(xs[0]);', errors: [read(0)] },
		{
			code: 'function f([head, ...rest]: [head: string, ...values: number[]]) { return rest[0]; }',
			errors: [read(0)],
		},
		{
			code: 'function f(xs: [...number[]]) { const values = [...xs] as const; use(xs[0], values[0]); }',
			errors: [read(0), read(0)],
		},
		{
			code: 'function f([head, ...rest]: [string, ...number[]] | [string, number]) { return rest[0]; }',
			errors: [read(0)],
		},
		{
			code: 'type Missing = undefined; function f(xs: string[] | Missing) { return xs?.[0]; }',
			errors: [read(0)],
		},
		{
			code: 'function f(xs: string[]) { use(xs.reverse()[0], xs.sort()[0], xs.splice(1)[0]); }',
			errors: [read(0), read(0), read(0)],
		},
		{
			code: "function parse(text: string) { const parts = text.split(','); return parts.length === 1 ? parts[0] : null; }",
			errors: [read(0)],
		},
		{ code: 'const keys = Object.keys(value); use(keys[0]);', errors: [read(0)] },
		{
			code: 'const xs = Array.from(source); use(xs.at(0), xs?.at(1), xs.at(-0));',
			errors: [read(0), read(1), read(0)],
		},
		{
			code: 'const xs = [1]; const first = 0; use(xs[first], xs[4294967294]);',
			errors: [read(0), read(4_294_967_294)],
		},
		{
			code: "const xs = [1]; const x: number = xs[0]; const y = xs[/* first */'1'];",
			errors: [read(0), read(1)],
		},

		{
			code: 'function read(xs: ReadonlyMap<string, number>) { for (const entry of xs) use(entry[0]); }',
			errors: [{ messageId: 'inlineTuple', data: { index: '0' } }],
		},
		{
			code: 'function f(xs: readonly number[] | undefined) { return [xs?.filter(ok)[0], xs?.filter(ok).at(0), xs?.filter(ok)[1]]; }',
			errors: [read(0), read(0), read(1)],
		},
		{
			code: 'type Pair = readonly [string, number]; function name(tools: { query: Pair }) { return tools.query[0]; }',
			errors: [{ messageId: 'inlineTuple', data: { index: '0' } }],
		},
		{
			code: 'const pair = [1, 2] as const; const alias = pair; use(alias.at(1));',
			errors: [{ messageId: 'inlineTuple', data: { index: '1' } }],
		},
	],
});

UNTYPED_RULE_TESTER.run('no-array-indexing', eslintRule(NO_ARRAY_INDEXING), {
	valid: ['const xs=[1]; const first=xs[0];'],
	invalid: [
		{
			code: 'const pair: readonly [number, number] = [1, 2]; use(pair[0]);',
			errors: [{ messageId: 'inlineTuple', data: { index: '0' } }],
		},
		{
			code: 'const xs=[1]; const first=xs[(0)];',
			errors: [
				{
					...read(0),
					suggestions: [
						{ messageId: 'bind', output: 'const xs=[1]; const [first] = xs;' },
					],
				},
			],
		},
		{
			code: 'const pair=[1,2] as const; const right=pair.at(1);',
			errors: [
				{
					messageId: 'tuple',
					suggestions: [
						{
							messageId: 'bind',
							output: 'const pair=[1,2] as const; const [, right] = pair;',
						},
					],
				},
			],
		},
		{
			code: "const xs = [1]; const x = xs['0'];",
			errors: [
				{
					...read(0),
					suggestions: [{ messageId: 'bind', output: 'const xs = [1]; const [x] = xs;' }],
				},
			],
		},
		{
			code: 'const xs = [1, 2]; const x = xs.at(1);',
			errors: [
				{
					...read(1),
					suggestions: [
						{ messageId: 'bind', output: 'const xs = [1, 2]; const [, x] = xs;' },
					],
				},
			],
		},
	],
});

function read(index: number) {
	return { messageId: 'destructure', data: { index: String(index) } };
}
