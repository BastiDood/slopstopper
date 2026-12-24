import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_REPEATED_TYPE_EXPRESSIONS } from './index.ts';

OXLINT_RULE_TESTER.run('no-repeated-type-expressions', NO_REPEATED_TYPE_EXPRESSIONS, {
	valid: [
		'type T<A> = Readonly<keyof A> | Readonly<keyof A>',
		'type T<A> = Readonly<keyof A> & Readonly<keyof A>',

		'type T = [keyof A, ...(keyof B)[]]',
		'type T = [keyof A, ...(keyof A<string>)[]]',
		'type T = [A, A, string, string]',
		'type T = [A["a"], A["b"]]',
		'type T = [Box<A>, Box<B>]',
		'type A = keyof X; type B = keyof X;',
		'type T = [<X>() => keyof X, <X>() => keyof X]',
		'type T = keyof X | keyof X;',
		'type T = [Promise<keyof X>, Promise<keyof Y>]',
	],
	invalid: [
		{
			code: 'type T<A> = Promise<keyof A> | Array<keyof A>',
			errors: [{ messageId: 'report' }],
		},

		{ code: 'type T = [keyof A, string, ...(keyof A)[]]', errors: [{ messageId: 'report' }] },
		{
			code: "type T = {first: X['id']; second: X[ /* id */ 'id']}",
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'type T = [Box<keyof A>, Box<keyof A>, Box<keyof A>]',
			errors: [{ messageId: 'report' }],
		},
		{ code: 'type T = Pair<Box<A>, Box<A>>', errors: [{ messageId: 'report' }] },
		{
			code: 'let pair: [keyof Store<T>, ...(keyof Store<T>)[]]',
			errors: [{ messageId: 'report' }],
		},
		{ code: 'type T<A> = [keyof A, ...(keyof A)[]]', errors: [{ messageId: 'report' }] },
		{
			code: 'type T = readonly [keyof Servers, ...(keyof Servers)[]]',
			errors: [{ messageId: 'report' }],
		},
	],
});

UNTYPED_RULE_TESTER.run('no-repeated-type-expressions', eslintRule(NO_REPEATED_TYPE_EXPRESSIONS), {
	valid: ['type Pair<A, B> = [keyof A, ...(keyof B)[]];'],
	invalid: [
		{ code: 'type Pair<A> = [keyof A, ...(keyof A)[]];', errors: [{ messageId: 'report' }] },
	],
});
