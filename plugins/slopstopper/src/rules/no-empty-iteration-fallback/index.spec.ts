import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_EMPTY_ITERATION_FALLBACK } from './index.ts';

OXLINT_RULE_TESTER.run('no-empty-iteration-fallback', NO_EMPTY_ITERATION_FALLBACK, {
	valid: [
		'rows.flatMap(async row => await (row.items ?? []));',
		'rows.flatMap(async row => row.items ?? []);',
		'rows.flatMap(function* (row) { return row.items ?? []; });',
		'const recursive = ready ? [] : recursive;',
		'users.flatMap(user => user.emails);',
		'users.flatMap(user => user.active ? user.work : user.home);',
		'users.flatMap(user => [user.active ? user.emails : []]);',
		'users.map(user => user.active ? [user.email] : []);',
		'users.flatMap(user => { const nested = () => []; return [nested]; });',
		'users.reduce<string[]>((emails, user) => { if (user.active) emails.push(user.email); return emails; }, []);',
		// A nullish fallback outside a `.flatMap` return is not reported.
		'const items = maybe ?? [];',
		'const lists = xs.map(x => x.items ?? []);',
		// A non-empty fallback is not reported.
		'const flat = xs.flatMap(x => x.items ?? defaults);',
		// The fallback belongs to a nested function, not to the callback.
		'const flat = xs.flatMap(x => { const items = () => x.items ?? []; return [items]; });',
		// The function is no callback of `.flatMap`.
		'const flat = xs.flatMap(identity, x => x ?? []);',
		'if (typeof result !== "undefined") { const [head, ...tail] = result.items; use(head, tail); }',
		'const empty = []; empty.push(item); for (const x of items ?? empty) use(x);',
		'const [head, ...tail] = items ?? defaults;',
		'const [head, ...tail] = [];',
		'for (const key in items ?? []) use(key);',
		'const copy = [...(items ?? [])];',
		'const entries = (items ?? []).slice();',
		'const transform = (items ?? []).map;',
		'(items ?? [defaultItem]).forEach(use);',
		'let entries = items ?? []; entries.forEach(use);',
		'export const entries = items ?? []; entries.forEach(use);',
		'const entries = items ?? []; entries.forEach(use); cache(entries);',
		'const entries = items ?? []; { const entries = defaults; entries.forEach(use); }',
	],
	invalid: [
		{ code: 'xs.flatMap(x=>x.active && []);', errors: [{ messageId: 'flatMapFallback' }] },
		{
			code: 'for(const x of (ready ? rows : []) ?? defaults) use(x);',
			errors: iterationFallback('ready ? rows : []', 'ready'),
		},
		{
			code: 'async function run(){for(const x of await (pending ?? [])) use(x);}',
			errors: iterationFallback('pending ?? []', 'pending'),
		},
		{
			code: 'for (const item of items || []) use(item);',
			errors: iterationFallback('items || []', 'items'),
		},
		{
			code: 'for (const item of ready ? items : []) use(item);',
			errors: iterationFallback('ready ? items : []', 'ready'),
		},
		{
			code: 'for (const item of missing ? [] : items) use(item);',
			errors: iterationFallback('missing ? [] : items', 'missing'),
		},
		{
			code: 'for (const item of a ?? (b ?? [])) use(item);',
			errors: iterationFallback('b ?? []', 'b'),
		},
		{
			code: 'for (const item of ok ? get()?.items ?? [] : other) use(item);',
			errors: iterationFallback('get()?.items ?? []', 'get()'),
		},
		{
			code: 'const empty = [] as const; for (const [i, item] of (groups[key]?.items ?? empty).entries()) use(item);',
			errors: iterationFallback('groups[key]?.items ?? empty', 'groups[key]'),
		},
		{
			code: 'for (const x of obj.read?.() ?? []) use(x);',
			errors: iterationFallback('obj.read?.() ?? []', 'obj.read'),
		},
		{
			code: 'const [first,...rest] = reference.typeArguments?.params ?? [];',
			errors: [{ messageId: 'destructure', data: { value: 'reference.typeArguments' } }],
		},
		{ code: '[first,...rest] = items ?? [];', errors: [{ messageId: 'destructure' }] },
		{
			code: 'const { rows: [first,...rest] = [] } = result;',
			errors: [{ messageId: 'defaultPattern' }],
		},
		{
			code: 'const empty = []; users.flatMap(user => user.active ? [user.email] : empty);',
			errors: [{ messageId: 'flatMapFallback' }],
		},
		{
			code: 'users.flatMap(user => user.active ? [user.email] : []);',
			errors: [{ messageId: 'flatMapFallback' }],
		},
		{
			code: "users['flatMap'](user => user.disabled ? [] as string[] : user.emails);",
			errors: [{ messageId: 'flatMapFallback' }],
		},
		{
			code: 'xs.flatMap(x => { if (!x) return []; return [x]; });',
			errors: [{ messageId: 'flatMapFallback' }],
		},
		{
			code: 'xs.flatMap(x => { const result = x ? [x] : []; return result; });',
			errors: [{ messageId: 'flatMapFallback' }],
		},
		{ code: 'xs.flatMap(x => x.items || []);', errors: [{ messageId: 'flatMapFallback' }] },
		{
			code: 'xs.flatMap(x => x.active ? x.items ?? [] : []);',
			errors: [{ messageId: 'flatMapFallback' }],
		},
		{
			code: 'const summaries = runs.flatMap(({ baseline }) => baseline?.summary ?? []);',
			errors: [{ messageId: 'flatMapFallback' }],
		},
		{
			code: 'const flat = xs.flatMap(x => (x.items ?? []) as Item[]);',
			errors: [{ messageId: 'flatMapFallback' }],
		},
		{
			code: 'const flat = xs.flatMap(x => x.items ?? ([] as Item[]));',
			errors: [{ messageId: 'flatMapFallback' }],
		},
		{
			code: 'const flat = xs.flatMap(x => { const { items } = x; return items ?? []; });',
			errors: [{ messageId: 'flatMapFallback' }],
		},
		{
			code: 'const flat = xs.flatMap(((x) => x.items ?? []) as (x: X) => Item[]);',
			errors: [{ messageId: 'flatMapFallback' }],
		},
		{
			code: 'const flat = xs.flatMap(x => { const items = x.items ?? []; return items as Item[]; });',
			errors: [{ messageId: 'flatMapFallback' }],
		},
		{
			code: 'for (const item of getItems() ?? []) use(item);',
			errors: iterationFallback('getItems() ?? []', 'getItems()'),
		},
		{
			code: 'async function run() { for await (const item of (items ?? []) as Item[]) use(item); }',
			errors: iterationFallback('items ?? []', 'items'),
		},
		{
			code: '(items ?? []).forEach(use);',
			errors: iterationFallback('items ?? []', 'items'),
		},
		{
			code: "const labels = (items ?? [])['map'](label);",
			errors: iterationFallback('items ?? []', 'items'),
		},
		{
			code: 'const filtered = ((items ?? [] as Item[]) satisfies Item[]).filter(check);',
			errors: iterationFallback('items ?? [] as Item[]', 'items'),
		},
		{
			code: 'const entries = items ?? []; const source = entries; for (const entry of source) use(entry);',
			errors: iterationFallback('items ?? []', 'items'),
		},
		{
			code: 'const entries = (items ?? []) as Item[]; (entries as readonly Item[]).reduce(merge, seed);',
			errors: iterationFallback('items ?? []', 'items'),
		},
	],
});

UNTYPED_RULE_TESTER.run('no-empty-iteration-fallback', eslintRule(NO_EMPTY_ITERATION_FALLBACK), {
	valid: ['const entries = items ?? []; export { entries }; entries.forEach(use);'],
	invalid: [
		{ code: 'xs.flatMap(x => x ? [x] : []);', errors: [{ messageId: 'flatMapFallback' }] },
		{
			code: 'const summaries = runs.flatMap(({ baseline }) => baseline?.summary ?? []);',
			errors: [{ messageId: 'flatMapFallback' }],
		},
		{
			code: 'const entries = items ?? []; entries.forEach(use);',
			errors: iterationFallback('items ?? []', 'items'),
		},
	],
});

function iterationFallback(fallback: string, value: string) {
	return [{ messageId: 'iterationFallback', data: { fallback, value } }];
}
