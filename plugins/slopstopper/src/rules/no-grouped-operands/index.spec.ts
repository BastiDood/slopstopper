import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_GROUPED_OPERANDS } from './index.ts';

OXLINT_RULE_TESTER.run('no-grouped-operands', NO_GROUPED_OPERANDS, {
	valid: [
		{ code: 'const name = (await load()).name;', options: [{ preferDestructuring: true }] },
		'const n = count ?? 0; use(n > 0);',
		'const label = name ?? ""; use(label === "");',
		'const ratio = (a + b) / c;',
		'if ((enabled && ready) || force) run();',
		'use(a ?? b); new Item(flag ? left : right);',
		'const value = entries[a ?? b];',
		'const n = a ?? b; const v = (a && b) || c;',
		'if (!(a || b)) run();',
		'const value = a ?? b ?? c;',
		'const value = a ?? b ? x : y;',
		'if (first && (second || third)) run();',
		'const result = (ready && enabled) ? a : b;',
		'async function f() { if (await ready()) consume(await read()); }',
		'async function f() { return new Result(await read()); }',
		'async function f() { return import(await path()); }',
		'function* f() { while (yield ready) consume(yield next); }',
		'async function f() { return await read() ?? backup; }',
	],
	invalid: [
		{
			code: 'function* f(){for (const v = (yield k in obj); ; ) return v;}',
			errors: [{ messageId: 'grouped' }],
			output: null,
		},
		{
			code: 'const { name } = (await load());',
			errors: [{ messageId: 'grouped' }],
			output: 'const { name } = await load();',
		},
		{
			code: 'const result = (/* keep */ await load());',
			errors: [{ messageId: 'grouped' }],
			output: 'const result = /* keep */ await load();',
		},
		{
			code: 'const alias = (await load()).name;',
			options: [{ preferDestructuring: true }],
			errors: [{ messageId: 'grouped' }],
			output: 'const { name: alias } = await load();',
		},
		{ code: '(items ?? []).map(render);', errors: [{ messageId: 'operand' }] },
		{ code: '(items ?? [])[key](render);', errors: [{ messageId: 'operand' }] },
		{ code: '(a ?? b) || c;', errors: [{ messageId: 'operand' }] },
		{ code: 'a ?? (b && c);', errors: [{ messageId: 'operand' }] },
		{ code: '(a ? b : c) && d;', errors: [{ messageId: 'operand' }] },
		{ code: '(a ?? b) ? c : d;', errors: [{ messageId: 'operand' }] },
		{
			code: 'async function f() { return (await read()).method(); }',
			errors: [{ messageId: 'grouped' }],
			output: null,
		},
		{
			code: 'const name = (await load()).name;',
			errors: [{ messageId: 'grouped' }],
			output: 'const { name } = await load();',
		},
		{
			code: 'let alias = ((await /* keep */ load())).name;',
			errors: [{ messageId: 'grouped' }],
			output: 'let { name: alias } = await /* keep */ load();',
		},
		{
			code: 'const first = (await load())[0];',
			errors: [{ messageId: 'grouped' }],
			output: 'const { 0: first } = await load();',
		},
		{
			code: 'const name = (await load())?.name;',
			errors: [{ messageId: 'grouped' }],
			output: null,
		},
		{
			code: 'const name = (await load())[key];',
			errors: [{ messageId: 'grouped' }],
			output: null,
		},
		{
			code: 'const name: string = (await load()).name;',
			errors: [{ messageId: 'grouped' }],
			output: null,
		},
		{
			code: 'using file = (await load()).file;',
			errors: [{ messageId: 'grouped' }],
			output: null,
		},
		{
			code: 'const name = (await load()). /* keep */ name;',
			errors: [{ messageId: 'grouped' }],
			output: null,
		},
		{ code: '(count ?? 0) > 0;', errors: [{ messageId: 'operand' }] },
		{ code: '0 === (obj?.n ?? 0);', errors: [{ messageId: 'operand' }] },
		{ code: "(name ?? '') === '';", errors: [{ messageId: 'operand' }] },
		{ code: '10 < (n ?? defaultCount);', errors: [{ messageId: 'operand' }] },
		{ code: '(n || 1) + 1;', errors: [{ messageId: 'operand' }] },
		{ code: '(ok && value) !== other;', errors: [{ messageId: 'operand' }] },
		{ code: '(ok ? a : b).run();', errors: [{ messageId: 'operand' }] },
		{ code: '(callback ?? fallback)();', errors: [{ messageId: 'operand' }] },
		{
			code: 'async function f(){ return await (task ?? backup); }',
			errors: [{ messageId: 'operand' }],
		},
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

UNTYPED_RULE_TESTER.run('no-grouped-operands', eslintRule(NO_GROUPED_OPERANDS), {
	valid: ['if ((a && b) || c) run();'],
	invalid: [
		{
			code: 'function* f(){for (const v = (yield k in obj); ; ) return v;}',
			errors: [{ messageId: 'grouped' }],
			output: null,
		},
		{
			code: 'const value = (await read()).value;',
			errors: [{ messageId: 'grouped' }],
			output: 'const { value } = await read();',
		},
		{
			code: 'const label = (await read())["display-name"];',
			errors: [{ messageId: 'grouped' }],
			output: 'const { "display-name": label } = await read();',
		},
		{
			code: 'const value = (await read()).method();',
			errors: [{ messageId: 'grouped' }],
			output: null,
		},
		{
			code: 'const value = (await read())?.value;',
			errors: [{ messageId: 'grouped' }],
			output: null,
		},
		{ code: '(items ?? []).map(render);', errors: [{ messageId: 'operand' }] },
	],
});
