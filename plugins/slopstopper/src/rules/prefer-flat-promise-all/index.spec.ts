import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { PREFER_FLAT_PROMISE_ALL } from './index.ts';

OXLINT_RULE_TESTER.run('prefer-flat-promise-all', PREFER_FLAT_PROMISE_ALL, {
	valid: [
		'async function f(Promise, tasks:number[]){ const [a,b] = await Promise.all([head,Promise.all(tasks)]) }',
		'async function f(tasks:number[]){ const [a,b] = await Promise.all([Promise.all(tasks),Promise.all(tasks)]) }',
		'async function f(tasks:number[]){ const [a,b] = await Promise.all([head,Promise.all(tasks).catch(recover)]) }',
		'async function f(tasks: [string,number]){ const [a,b] = await Promise.all([head,Promise.all(tasks)]) }',
	],
	invalid: [
		{
			code: 'async function f(tasks:Promise<string>[]){ const [a,b] = await Promise.all([head,Promise.all(tasks)]) }',
			errors: [{ messageId: 'report' }],
		},
		{
			code: 'async function f(tasks:number[]){ const [a,b] = await Promise.all([head,Promise.all(tasks.map(load))]) }',
			errors: [{ messageId: 'report' }],
		},
	],
});
