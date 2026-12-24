import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_PARENTHESIZED_AWAIT_YIELD } from './index.ts';

OXLINT_RULE_TESTER.run('no-parenthesized-await-yield', NO_PARENTHESIZED_AWAIT_YIELD, {
	valid: [
		'async function f() { if (await ready()) consume(await read()); }',
		'async function f() { return new Result(await read()); }',
		'async function f() { return import(await path()); }',
		'async function f() { return (await read()).method(); }',
		'function* f() { while (yield ready) consume(yield next); }',
		'async function f() { return await read() ?? backup; }',
	],
	invalid: [
		{
			code: 'async function f() { return (await read()) + 1; }',
			errors: [{ messageId: 'grouped' }],
		},
		{
			code: 'async function f() { return (await load())(); }',
			errors: [{ messageId: 'grouped' }],
		},
		{
			code: 'async function f() { consume((/* before */ await read())); }',
			errors: [{ messageId: 'grouped' }],
		},
		{
			code: 'async function f() { if ((await ready())) run(); }',
			errors: [{ messageId: 'grouped' }],
		},
		{
			code: 'function* f() { return (yield* values).method(); }',
			errors: [{ messageId: 'grouped' }],
		},
		{ code: 'function* f() { return (yield) ?? value; }', errors: [{ messageId: 'grouped' }] },
	],
});
