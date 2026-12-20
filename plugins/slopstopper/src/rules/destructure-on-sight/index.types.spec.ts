import { eslintRule, TYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';

import { DESTRUCTURE_ON_SIGHT } from './index.ts';

TYPED_RULE_TESTER.run('destructure-on-sight', eslintRule(DESTRUCTURE_ON_SIGHT), {
	valid: [
		'declare function identity<T>(value: T): T; const values = identity([1, 2]); const [a, b, c] = values; use(a, b, c);',
		'const { values } = { values: [1, 2] }; const [a, b, c] = values; use(a, b, c);',
		// The initializer narrows the annotated binding before the second declaration.
		"type U = {kind:'a'; v:number} | {kind:'b'; w:string}; declare const a: {kind:'a'; v:number}; const result: U = a; const { v } = result; v.toFixed();",
		// `b` exists on only one member of the union, so destructuring it would not type-check.
		"type U = { type: 'a'; b: number } | { type: 'c' }; function f(x: U) { return x.type === 'a' ? x.b : 0; }",
		"type U = { type: 'a'; b: number; id: number } | { type: 'c'; id: number }; declare const values: U[]; for (const x of values) { const { id } = x; if (x.type === 'a') use(id, x.b); }",
	],
	invalid: [
		// Every read property exists on the type, so a narrowing read no longer exempts the binding.
		{
			code: "type P = { type: 'a' | 'c'; b: number }; function f(x: P) { return x.type === 'a' ? x.b : 0; }",
			errors: [
				{
					messageId: 'destructure',
					suggestions: [
						{
							messageId: 'destructureInto',
							output: "type P = { type: 'a' | 'c'; b: number }; function f({ type, b }: P) { return type === 'a' ? b : 0; }",
						},
					],
				},
			],
		},
	],
});
