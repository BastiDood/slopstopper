import { eslintRule, TYPED_RULE_TESTER, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { PREFER_CALLER_GUARD } from './index.ts';

const CALLBACK =
	'onSelectionChange(showSelection); function showSelection(item: Item | null) { if (item !== null) preview(item); }';

OXLINT_RULE_TESTER.run('prefer-caller-guard', PREFER_CALLER_GUARD, {
	valid: [
		'onSelectionChange(item => { if (item !== null) showSelection(item); });',
		'function showSelection(item: Item) { preview(item); }',
		'function check(x) { if (x === null) throw new Error(); use(x); }',
		'function parse(x) { if (x === null) return fallback; return read(x); }',
		'function lookup(x) { if (!x) return; if (ok) return read(x); }',
		'function write(x) { if (x === null) clear(); else use(x); }',
		'function write(x) { before(); if (x != null) use(x); }',
		'function write(x) { if (x != null) use(x); after(); }',
		'function write(x) { if (x == null) { log(); return; } use(x); }',
		'function write(x) { if (x !== null && ready()) use(x); }',
		'function write(x) { if (x.status === "unavailable") return; use(x); }',
		'function write(x) { if (x === "ready") use(x); }',
		'function write(x) { if (x.length === 32) return; use(x); }',
		'function write(x) { if (x < 100) return; use(x); }',
		'function write(x, other) { if (x === other) return; use(x); }',
		'function outer(x) { function write(y) { if (x !== null) use(y); } }',
		'function write(x, Number) { if (Number.isNaN(x)) return; use(x); }',
		'function write(x, undefined) { if (x === undefined) return; use(x); }',
		'function write(x = create()) { if (!x) return; use(x); }',
		'function* stream(x) { if (!x) return; yield x; }',
		'class C { constructor(x) { if (x) use(x); } }',
		'const accepts = x => x != null && isValid(x);',
		'function write(x) { if (x === null) return; }',
		'function write(x) { if (x !== null) {} }',
	],
	invalid: [
		{
			code: 'function write(x = null) { if (x == null) return; use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: CALLBACK,
			errors: [
				{ messageId: 'callerGuard', data: { test: 'item !== null', outcome: 'falsy' } },
			],
		},
		{
			code: 'const write = function(x) { if (null == x) { return; } use(x); };',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'function write(x) { if (x === undefined) return; use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'function write(x?: string) { if (typeof x === "undefined" || x === "") return; use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'const write = (x: string | false) => { if (x !== false) use(x); };',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'class C { write(x) { if (x === -1) return; else use(x); } }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'function select(i) { if (i < 0) return; use(i); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'function select(i) { if (-1 < i) use(i); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'function write(x) { if (x === 0n) return; use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'function write(x) { if (!x) return; use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'function write(x) { if (x.length === 0) return; use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'function write(x) { if (x != null && x.size > 0) use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'function write(x) { if (Object.is(x, NaN)) return; use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'function write(x) { if (x !== x) return; use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'const EMPTY = {}; function write(x) { if (x === EMPTY) return; use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'function write(x) { if (Number.isNaN(x)) return; use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'const o = { write(x) { if (Number.isFinite(x)) use(x); } };',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'function write(x) { if (x === -Infinity) return; use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'const NONE = Symbol(); function write(x) { if (x === NONE) return; use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'enum State { None, Active } function write(x) { if (x !== State.None) use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'const MISS = -1; function write(x) { x !== MISS && use(x); }',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'const write = x => void (x === "none" ? void 0 : use(x));',
			errors: [{ messageId: 'callerGuard' }],
		},
		{
			code: 'function write(x) { if (x === void 0) return; use(x.map(y => { return y.id; })); }',
			errors: [{ messageId: 'callerGuard' }],
		},
	],
});

UNTYPED_RULE_TESTER.run('prefer-caller-guard', eslintRule(PREFER_CALLER_GUARD), {
	valid: ['function write(x) { if (x != null) use(x); log(); }'],
	invalid: [{ code: CALLBACK, errors: [{ messageId: 'callerGuard' }] }],
});

TYPED_RULE_TESTER.run('prefer-caller-guard', eslintRule(PREFER_CALLER_GUARD), {
	valid: [
		'function compare(x: number, other: 0) { if (x === other) return; use(x); }',
		'declare const other: number; function select(i: number) { if (i === other) return; use(i); }',
	],
	invalid: [
		{
			code: 'declare const MISS: -1; function select(i: number) { if (i === MISS) return; use(i); }',
			errors: [{ messageId: 'callerGuard' }],
		},
	],
});
