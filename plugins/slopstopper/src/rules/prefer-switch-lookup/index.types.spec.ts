import { eslintRule, TYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';

import { PREFER_SWITCH_LOOKUP } from './index.ts';

TYPED_RULE_TESTER.run('prefer-switch-lookup', eslintRule(PREFER_SWITCH_LOOKUP), {
	valid: [
		// A union comparand names no single case, ...
		'declare const x: string; declare const A: "a"; declare const U: "a" | "b"; const v = x === A || x === U;',
		// ... and neither does an `any` comparand.
		'declare const x: string; declare const A: "a"; declare const N: any; const v = x === N || x === A;',
		// An element of a string array can be a whole word, and `any` can be anything.
		'declare const words: string[]; export const v = "a b c".includes(words[0]!);',
		'declare const text: any; export const v = "abc".includes(text[0]);',
		// A constant character is searched for in a text.
		'declare const COMMA: ","; export const v = "a, b".includes(COMMA);',
	],
	invalid: [
		// Declared constants have no initializer, but their literal types name cases.
		{
			code: 'declare const x: unknown; declare const A: "a"; declare const T: true; const v = x === A || x === T;',
			errors: [{ messageId: 'switchChain', data: { discriminant: 'x', count: 2 } }],
		},
		// The checker proves that a member is a string, and that an inferred value is a union of characters.
		{
			code: 'declare const token: { text: string }; export const v = "abc".includes(token.text[0]!);',
			errors: [{ messageId: 'switchCharacters', data: { count: 3, advice: '' } }],
		},
		{
			code: 'declare function sign(): "+" | "-"; export const v = "+-".includes(sign());',
			errors: [{ messageId: 'switchCharacters', data: { count: 2, advice: '' } }],
		},
		// The same comparands name the keys of a table.
		{
			code: 'declare const A: "a"; declare const B: "b"; const T = [A, B]; const f = (x: "a" | "b") => T.includes(x);',
			errors: [
				{
					messageId: 'switchMembership',
					data: {
						table: 'array',
						count: 2,
						advice: ' Preserve the identity, evaluation order, and effects of the original entries.',
					},
				},
			],
		},
		// The parser of ESLint leaves an unannotated binding without `typeAnnotation`, and the `Set` rewrite still applies.
		{
			code: 'declare const a: string, b: string; const A = [a, b]; export const g = (x: string) => A.includes(x);',
			output: 'declare const a: string, b: string; const A = new Set([a, b]); export const g = (x: string) => A.has(x);',
			errors: [{ messageId: 'preferSet', data: { name: 'A' } }],
		},
	],
});
