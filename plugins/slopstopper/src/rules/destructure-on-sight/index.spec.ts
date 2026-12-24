import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { DESTRUCTURE_ON_SIGHT } from './index.ts';

OXLINT_RULE_TESTER.run('destructure-on-sight', DESTRUCTURE_ON_SIGHT, {
	valid: [
		'const handler = () => 42; const { name } = handler; use(name);',
		'const Handler = class {}; const { name } = Handler; use(name);',
		'const values = [1, 2]; const [first, second, third] = values; use(first, second, third);',
		'const { output } = build(); const [script] = output; if (output.length !== 1) throw Error(); use(script);',
		'const { output } = build(); await refresh(); const [script] = output; use(script);',
		// A later getter or iterator close can mutate the projected value.
		'const { output, metadata } = build(); const [script] = output; use(script, metadata);',
		'const [output] = files; const [script] = output; use(script);',
		'const { output } = build(); const [script] = output; register(() => output); use(script);',
		// A whole use: a method call that needs `this`, a member write, and an optional or computed read.
		'function f(x) { return x.m(); }',
		'function f(x) { x.a = 1; return x.b; }',
		'function f(x) { return x?.a; }',
		'function f(x, k) { return x[k]; }',
		// A read from a nested function would capture a snapshot.
		'function f(x) { return () => x.a; }',
		// Reassigned, `let`, exported, and already destructured bindings.
		'function f(x) { x = g(); return x.a; }',
		'let x = g(); h(x.a);',
		'export const x = g(); h(x.a);',
		'function f({ a }) { return a; }',
		// Without type information, a narrowing read stands for a union that destructuring would not type-check.
		"function f(x) { return x.type === 'a' ? x.b : 0; }",
		'function f(x) { effect(); const { a } = x; return a; }',
		'function f(x) { const { a } = x; return x.m(a); }',
		'function f(x) { const { a } = x; x.b++; return a; }',
		'function f(x) { const { a } = x; return [x, a]; }',
		'function f({ x }) { return x.a; }',
		'for (const x of xs) { const { a } = x; emit({ x, a }); }',
		'for (const x of xs) { const { a } = x; output.push({ target: x, a }); warnings.push({ target: x, a }); }',
		'for (const x of xs) { const { a } = x; output.push({ x, a }); inspect(x); warnings.push({ x, a }); }',
	],
	invalid: [
		{
			code: 'type Box<T> = { item: T }; function first(box: Box<[number]>) { return box.item[0]; } function second(box: Box<number[]>) { return box.item[0]; }',
			errors: [
				{
					messageId: 'destructure',
					suggestions: [
						{
							messageId: 'destructureInto',
							output: 'type Box<T> = { item: T }; function first({ item: [item] }: Box<[number]>) { return item; } function second(box: Box<number[]>) { return box.item[0]; }',
						},
					],
				},
				{
					messageId: 'destructure',
					suggestions: [
						{
							messageId: 'destructureInto',
							output: 'type Box<T> = { item: T }; function first(box: Box<[number]>) { return box.item[0]; } function second({ item }: Box<number[]>) { return item[0]; }',
						},
					],
				},
			],
		},
		{
			code: 'function view(tools: {query: readonly [string, number], describe: readonly [string, number]}) { return [tools.query[0], tools.describe[0]]; }',
			errors: [
				{
					messageId: 'destructure',
					suggestions: [
						{
							messageId: 'destructureInto',
							output: 'function view({ query: [query], describe: [describe] }: {query: readonly [string, number], describe: readonly [string, number]}) { return [query, describe]; }',
						},
					],
				},
			],
		},
		{
			code: 'function f(obj: { pair: [() => void] }) { obj.pair[0](); }',
			errors: [
				{
					messageId: 'destructure',
					suggestions: [
						{
							messageId: 'destructureInto',
							output: 'function f({ pair }: { pair: [() => void] }) { pair[0](); }',
						},
					],
				},
			],
		},
		{
			code: 'const result = load()\nconst { id } = result;\n[id].forEach(use);',
			errors: [{ messageId: 'destructureProjection', suggestions: [] }],
		},
		{
			code: 'const { output } = await build(options); const [script] = output; use(script);',
			errors: [
				projectionError('const { output: [script] } = await build(options); use(script);'),
			],
		},
		{
			code: 'const { result: { data: row } } = load(); const { id: key } = row; use(key);',
			errors: [
				projectionError('const { result: { data: { id: key } } } = load(); use(key);'),
			],
		},
		{
			code: 'const result = load(); const { id } = result; use(id);',
			errors: [projectionError('const { id } = load(); use(id);')],
		},
		{
			code: 'const { output } = build(); const [script = fallback()] = output; use(script);',
			errors: [{ messageId: 'destructureProjection', suggestions: [] }],
		},
		{
			code: "async function save(x) { 'use server'\n const { id } = x;\n [id].forEach(emit) }",
			errors: [{ messageId: 'destructureProjection', suggestions: [] }],
		},
		{
			code: "function f(x) { const { a } = x; 'use strict'; return a; }",
			errors: [{ messageId: 'destructureProjection', suggestions: [] }],
		},
		{
			code: 'function f(x) { const { a } = x; const { b } = x; return a + b; }',
			errors: [{ messageId: 'destructureProjection', suggestions: [] }],
		},
		{
			code: 'function f({ finding }) { const { misses, runs, maxFailureRate: { failures, per } } = finding; return [misses, runs, failures, per]; }',
			errors: [
				projectionError(
					'function f({ finding: { misses, runs, maxFailureRate: { failures, per } } }) { return [misses, runs, failures, per]; }',
				),
			],
		},
		{
			code: 'const f = x => { const [first, , third] = x; return first + third; };',
			errors: [projectionError('const f = ([first, , third]) => { return first + third; };')],
		},
		{
			code: 'for (const { candidate, pattern } of xs) { const { a, b } = candidate; use(a, b, pattern); }',
			errors: [
				projectionError(
					'for (const { candidate: { a, b }, pattern } of xs) { use(a, b, pattern); }',
				),
			],
		},
		{
			code: 'for await (const x of xs) { const [a, b] = x; use(a, b); }',
			errors: [projectionError('for await (const [a, b] of xs) { use(a, b); }')],
		},
		{
			code: 'for (const x of xs) use(x.a, x.b);',
			errors: [error('{ a, b }', 'for (const { a, b } of xs) use(a, b);')],
		},
		{
			code: 'for (const x of xs) { const { a: alias } = x; use(alias, x.a, x.b); }',
			errors: [
				projectionError('for (const { a: alias, b } of xs) { use(alias, alias, b); }'),
			],
		},
		{
			code: 'for (const x of xs) { const { a: alias } = x; { const alias = 2; use(alias, x.a); } use(alias); }',
			errors: [{ messageId: 'destructureProjection', suggestions: [] }],
		},
		{
			code: 'function f(x, y = a) { const { a } = x; return a + y; }',
			errors: [{ messageId: 'destructureProjection', suggestions: [] }],
		},
		{
			code: 'function f(x: Source) { const { a }: Pick<Source, "a"> = x; return a; }',
			errors: [{ messageId: 'destructureProjection', suggestions: [] }],
		},
		{
			code: "for (const comparison of enforcement.comparisons ?? []) { const { grader, decision } = comparison; if (decision === 'failed') failed.push({ case: id, grader, comparison }); if (decision === 'unresolved') unresolved.push({ case: id, grader, comparison }); }",
			errors: [{ messageId: 'destructureOutput', suggestions: [] }],
		},
		// Properties keep the order of their first read; the type annotation and the default stay.
		{
			code: 'function f(x: T = d) { return x.b + x.a + x.b; }',
			errors: [error('{ b, a }', 'function f({ b, a }: T = d) { return b + a + b; }')],
		},
		{
			code: 'const x = g(); h(x.a);',
			errors: [error('{ a }', 'const { a } = g(); h(a);')],
		},
		// A lone `length` keeps the binding's name.
		{
			code: 'const t = s.trim(); f(t.length);',
			errors: [
				{
					messageId: 'destructure',
					data: { name: 't' },
					suggestions: [
						{
							messageId: 'destructureInto',
							data: { name: 't', pattern: '{ length: tLength }' },
							output: 'const { length: tLength } = s.trim(); f(tLength);',
						},
					],
				},
			],
		},
		// Parameters that read only the same property are reported together and keep their names.
		{
			code: 'const c = (left, right) => left.position - right.position;',
			errors: [
				{
					messageId: 'destructureParameters',
					data: { property: 'position', names: 'left`, `right' },
					suggestions: [
						{
							messageId: 'destructureParametersInto',
							output: 'const c = ({ position: left }, { position: right }) => left - right;',
						},
					],
				},
			],
		},
		// A bare arrow parameter gets parentheses.
		{
			code: 'const f = x => x.a;',
			errors: [error('{ a }', 'const f = ({ a }) => a;')],
		},
		// A clash with another binding, a reserved word, or a `'use strict'` body leaves only the report.
		{
			code: 'function f(x, a) { return x.a + a; }',
			errors: [{ messageId: 'destructure', suggestions: [] }],
		},
		{
			code: 'function f(x) { return x.default; }',
			errors: [{ messageId: 'destructure', suggestions: [] }],
		},
		{
			code: 'function f(x) { "use strict"; return x.a; }',
			errors: [{ messageId: 'destructure', suggestions: [] }],
		},
	],
});

UNTYPED_RULE_TESTER.run('destructure-on-sight', eslintRule(DESTRUCTURE_ON_SIGHT), {
	valid: [],
	invalid: [
		{
			code: 'const { output } = await build(); const [script] = output; if (typeof script === "undefined") throw Error(); use(script);',
			errors: [
				projectionError(
					'const { output: [script] } = await build(); if (typeof script === "undefined") throw Error(); use(script);',
				),
			],
		},
		{
			code: 'for (const { candidate } of xs) { const { a } = candidate; use(a); }',
			errors: [projectionError('for (const { candidate: { a } } of xs) { use(a); }')],
		},
		{
			code: 'function f(x: T) { return x.a; }',
			errors: [error('{ a }', 'function f({ a }: T) { return a; }')],
		},
	],
});

function projectionError(output: string) {
	return {
		messageId: 'destructureProjection',
		suggestions: [{ messageId: 'destructureInto', output }],
	};
}

function error(pattern: string, output: string) {
	return {
		messageId: 'destructure',
		data: { name: 'x' },
		suggestions: [{ messageId: 'destructureInto', data: { name: 'x', pattern }, output }],
	};
}
