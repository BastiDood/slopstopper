import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { PREFER_SWITCH_LOOKUP } from './index.ts';

const LARGE_ARRAY =
	"['k0', 'k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8', 'k9', 'k10', 'k11', 'k12', 'k13', 'k14', 'k15', 'k16']";
const KEEP_ENTRIES =
	' Preserve the identity, evaluation order, and effects of the original entries.';
const KEEP_RECEIVER = ' Preserve the original receiver when calling each handler.';

OXLINT_RULE_TESTER.run('prefer-switch-lookup', PREFER_SWITCH_LOOKUP, {
	valid: [
		'const a=b; const b=a; function check(x){ return b.includes(x); }',
		'const m=new Map(); m.set(1,2); read(m.get(k)); m.set(2,3); use(m.get(k));',
		'const m=new Map(); m.set(1,2); if(ok)m.set(2,3); use(m.get(k));',
		'const m=new Map(); m.set(1,2); m.set(2,3); m.clear(); use(m.get(k));',
		'const m=new Map(); m.set(1,2); m.set(2,3); function read(){return m.get(k)}',
		'const m=new Map(); m.set(1,2); m.set(2,m.get(1)); use(m.get(k));',
		'const rows=[1,2]; function f(x){return rows.every(v=>v===x)}',
		'const v = x === 1 || x === 1;',
		'const v = (x === 1 && a) || (y === 2 && b);',
		'function f(x) { if ((x === 1 || x === 2) && ready()) return 1; if (x === 3) return 2; }',
		'const v = (x === 1 || x === 2) ? a : x === 3 ? b : c;',
		'const group = new Set([1,2]); if (group.has(x)) a(); else if ([3,4].includes(x)) b();',
		// Only `===` counts.
		'const v = x == 1 || x == 2;',
		// Comparisons against `null`, `undefined`, or other references guard or narrow values instead of naming cases.
		'const v = x === null || x === undefined || x === y;',
		// A `let` variable can change, so it names no case.
		"let a = 'a'; const v = x === a || x === 'b';",
		// A shared constant does not make the compared values one discriminant.
		"const A = 'a'; const v = x === A || y === A;",
		// A `const` object names no case through a property that it lacks, or through a nested member.
		"const K = { A: 'a' } as const; const v = x === K.B || x === K.C;",
		'const K = { A: { B: 1, C: 2 } } as const; const v = x === K.A.B || x === K.A.C;',
		// A member of a call result is no discriminant.
		'const v = f().b === 1 || f().b === 2;',
		// The negated form is left to `prefer-de-morgan`, which turns it into the positive form.
		'const v = x !== 1 && x !== 2;',
		// `prefer-switch` reports the `if` chain that this test belongs to.
		'function f() { if (x === 0) return; if (x === 1 || x === 2) return; }',
	],
	invalid: [
		{
			code: 'const m=new Map(); m.set(1,2); m.set(2,3); use(m.get(k));',
			errors: table('switchValues', '`Map`', 2),
		},
		{
			code: 'const {[k]: label}={a:1,b:2};use(label);',
			errors: table('switchValues', 'object', 2),
		},
		{
			code: 'const T={a:1,b:2}; const {[k]: label}=T;use(label);',
			errors: table('switchValues', 'object', 2),
		},
		{
			code: 'const v = (x === 1 && a) || (x === 2 && b) || fallback;',
			errors: [{ messageId: 'switch-guarded' }],
		},
		{
			code: 'if ((x === 1 && a) || (x === 2 && b)) run();',
			errors: [{ messageId: 'switch-guarded' }],
		},
		{
			code: 'const v = typeof x === "string" || typeof x === "number";',
			errors: on('typeof x', 2),
		},
		// Negated numbers name cases like other literals.
		{ code: 'const v = x === -1 || x === -2;', errors: on('x', 2) },
		// Same-file `const` literals name cases.
		{ code: "const A = 'a'; const B = `b`; const v = x === A || x === B;", errors: on('x', 2) },
		// So do enum members, on either side of the comparison.
		{ code: 'enum E { A, B } const v = x === E.A || E.B === x;', errors: on('x', 2) },
		// So do literal properties of a `const` object, with static or literal keys.
		{
			code: "const K = { A: 'a', 'B': 1 } as const; const v = x === K.A || x === K['B'];",
			errors: on('x', 2),
		},
		// A run can start after an operand that does not fit, and the report covers only the run.
		{
			code: 'const v = x === 1 || y === 1 || y === 2;',
			errors: [
				{
					messageId: 'switchChain',
					data: { discriminant: 'y', count: 2 },
					column: 21,
					endColumn: 39,
				},
			],
		},
		// One chain can hold several runs on different values.
		{
			code: 'const v = x === 1 || x === 2 || a || y === 1 || y === 2;',
			errors: [...on('x', 2), ...on('y', 2)],
		},
		// The test of an `if` that no `prefer-switch` chain claims.
		{
			code: 'if (y === 1) {} else if (y === 2) {} else if (x === 1 || x === 2) {}',
			errors: on('x', 2),
		},
		// A chain longer than the `membership` limit becomes a `Set`.
		{
			code: 'const v = x === 1 || x === 2 || x === 3 || x === 4 || x === 5 || x === 6 || x === 7 || x === 8 || x === 9 || x === 10 || x === 11 || x === 12 || x === 13 || x === 14 || x === 15 || x === 16 || x === 17;',
			errors: [{ messageId: 'setChain', data: { discriminant: 'x', count: 17, limit: 16 } }],
		},
	],
});

function on(discriminant: string, count: number) {
	return [{ messageId: 'switchChain', data: { discriminant, count } }];
}

OXLINT_RULE_TESTER.run('prefer-switch-lookup tables', PREFER_SWITCH_LOOKUP, {
	valid: [
		'export const T = { a: () => 1 };',
		'export const T = { a: () => 1, b: 2 };',
		'export const T = { a: { run() {} }, b: { run() {} } };',
		"import { run } from './actions'; export const T = { run, stop() {} };",
		'function run() {} run = other; export const T = { run, stop() {} };',
		'export const T = { a() {}, b() {} }; T[k] = other;',
		'export const T = { a() { this.a = this.b; }, b() {} }; T[k]();',
		'export const T = { __proto__: () => 1, b() {} };',
		'export const T = { a() {}, [`a`]() {} };',
		'export const T = { a() {}, b() {} }; T.a();',
		"export const T = { a() {}, b() {} }; T['a' as const]();",
		'type T = string; const T = { a() {}, b() {} }; export { type T };',
		'export const T = { a() {}, b() {} }; const alias = T; Object.entries(alias);',
		'export const T = { a() {}, b() {} }; register(T);',
		'export const T = { a() {}, get b() { return f; } };',
		'export const T = { a() {}, [key]() {} };',
		"export const T = { a() {}, ['a']() {} };",
		{
			code: 'export const T = { k0() {}, k1() {}, k2() {}, k3() {}, k4() {}, k5() {}, k6() {}, k7() {}, k8() {}, k9() {}, k10() {}, k11() {}, k12() {}, k13() {}, k14() {}, k15() {}, k16() {}, k17() {}, k18() {}, k19() {}, k20() {}, k21() {}, k22() {}, k23() {}, k24() {} };',
		},
		// Iterating a table needs its entries, which a `switch` does not hold.
		"const A = ['a', 'b']; for (const a of A) f(a);",
		// An exported table above its limit stays for other modules, which can depend on the array itself.
		{
			code: `export const A = ${LARGE_ARRAY}; const f = (x: string) => A.includes(x);`,
		},
		// An exported array that is no case table gets no `Set` either.
		'export const A = list.map(f); const g = (x: string) => A.includes(x);',
		// A local `Object` shadows the global, so its `hasOwn` is no membership test.
		'function f(Object: { hasOwn(o: unknown, k: string): boolean }) { const T = { a: 1, b: 2 }; return Object.hasOwn(T, k); }',
		// An array exported by name gets no `Set` rewrite, which would change the value that other modules import.
		{
			code: `const A = ${LARGE_ARRAY}; export { A }; const f = (x: string) => A.includes(x);`,
		},
		// A write in this file shows that an exported table is no constant.
		'export const T = { a: 1, b: 2 }; export function set(k: string, v: number) { T[k] = v; } export const get = (k: string) => T[k];',
		"export const S = new Set(['a', 'b']); S.add(k); export const has = (x: string) => S.has(x);",
		"export const M = new Map([['a', 1], ['b', 2]]); M.delete(k); export const get = (x: string) => M.get(x);",
		"export const A = ['a', 'b']; A.push('c'); export const has = (x: string) => A.includes(x);",
		// A literal key, written as a template, a negated number, a boolean, or `null`, reads one known entry.
		"const T = { true: 'y', null: 'z' }; const v = T[true] + T[null] + T[k];",
		'const T = { a: 1, b: 2 }; const v = T[`a`] + T[k];',
		'const T = { a: 1, b: 2 }; const v = T[-1] + T[k];',
		// An inline table that is passed on, or that is no receiver of the lookup, is no lookup table.
		'f({ a: 1, b: 2 });',
		'const v = Object.hasOwn(k, { a: 1, b: 2 });',
		// A write to a projection or a call using it as a receiver can change the stored row.
		'const T = { a: { v: 1 } }; use(T[k].v); T[j].v++;',
		'const T = { a: { v: 1 } }; use(T[k].v); ({x: T[j].v} = source);',
		'const T = { a: { v: 1 } }; use(T[k].v); T[j].v();',
		'const T = { a: { inner: { v: 1 } } }; const row = T[k]; row.inner.v = 0;',
		'export const T = { a: { v: 1 } }; use(T[k].v);',
		{
			code: 'const T = { k0: { v: 1 }, k1: { v: 1 }, k2: { v: 1 }, k3: { v: 1 }, k4: { v: 1 }, k5: { v: 1 }, k6: { v: 1 }, k7: { v: 1 }, k8: { v: 1 }, k9: { v: 1 }, k10: { v: 1 }, k11: { v: 1 }, k12: { v: 1 }, k13: { v: 1 }, k14: { v: 1 }, k15: { v: 1 }, k16: { v: 1 } }; use(T[k].v);',
		},
		// Initialization must prove the table's keys and keep steady storage.
		'const T = { [key()]: 1, a: 2 }; use(T[k]);',
		'const T = { get v() { return 1; } }; use(T[k]);',
		'const T = { a: 1, __proto__: other }; use(T[k]);',
		'const T = { ...other, a: 1 }; use(T[k]);',
		'const T = { a: 1 }; const alias = T; alias[k] = 2; use(T[k]);',
		'const T = { a: 1 }; export const alias = T; use(T[k]);',
		'const T = [0, , 2]; use(T[k]);',
		'const T = [1, ...items]; use(T[k]);',
		'const T = [1, 2]; use(T.includes(k), T[i]);',
		'const T = Object.freeze(new Map([["a", 1]])); use(T.get(k));',
		'const T = new Map(); T.set("a", 1); use(T.get(k));',
		'const T = Object.freeze({ a: 1 }); function f(Object: { hasOwn(o: unknown, k: string): boolean }) { return Object.hasOwn(T, k); }',
		// Selectors must be pure and read data keys. A returned mutable row can change later matches.
		'function f(key: string) { return [{ get key() { return "a"; } }].some(row => row.key === key); }',
		'function f(key: string) { return [{ key: "a", ...other }].some(row => row.key === key); }',
		'function f(key: string) { return ["a", "b"].some(value => value === transform(key)); }',
		'const T = [{ key: "a", v: 1 }]; function f(key: string) { return T.find(row => row.key === key); }',
		'const T = [{ key: "a", v: 1 }]; function f(key: string) { T.find(row => row.key === key)!.key = "b"; }',
		// Owned branch tests produce no lookup diagnostic.
		'const T = ["a"]; function f(k: string) { if (T.includes(k)) return 1; if (k === "b") return 2; }',
		'const T = Object.freeze(["a"]); function f(k: string) { return T.includes(k) ? 1 : k === "b" ? 2 : 3; }',
		// A static read uses the table as a namespace of constants.
		"const K = { A: 'a', B: 'b' }; const v = K.A + K[k];",
		// A write changes the table, also as a destructuring or loop target.
		'const T = { a: 1, b: 2 }; T[k] = 3;',
		'const T = { a: 1, b: 2 }; [T[x], T[y]] = [T[y], T[x]];',
		'const T = { a: 1, b: 2 }; ({ v: T[x] } = o);',
		'const T = { a: 1, b: 2 }; for (T[x] of xs);',
		"const A = ['a', 'b']; [A.length] = [0];",
		// A handler table whose value is a `const` that holds no function cannot dispatch.
		"const LABEL = 'a'; function b() {} const H = { a: LABEL, b }; H[k]();",
		// Updates and `delete` write the table.
		'const T = { a: 1, b: 2 }; T[k]++;',
		'const T = { a: 1, b: 2 }; delete T[k];',
		// Passing the table on hands its entries to unknown code.
		"const M = new Map([['a', 1]]); g(M);",
		// A local class named `Set` is no keyed collection.
		"class Set { constructor(_: unknown) {} has(_: unknown) { return true; } } const S = new Set(['a']); const v = S.has(x);",
		// A computed array searched once, outside any function or loop, runs once.
		'const A = list.map(f); const v = A.includes(x);',
		// A called value from a table that holds a non-function is no dispatch.
		'function a() {} const H = { a, b: 1 }; H[k]();',
		// Reading only the size finds no entry.
		"const A = ['a', 'b']; const n = A.length;",
		// A table without entries has no case for a `switch`.
		'const A: string[] = []; const v = A.includes(x);',
		'const M = new Map<string, number>([]); const v = M.get(k);',
		// A called handler that is also read as a value is no dispatch.
		'const H = { a: () => 1, b: () => 2 }; log(H[k]); H[k]();',
		'const H = { a: () => 1, b: () => 2 }; H[k](); log(H[k].name);',
		'const H = { a: () => 1, b: () => 2 }; const h = H[k]; h(); log(h); H[k]();',
		// A `Set` or `Map` above its limit is left alone.
		{
			code: `const S = new Set(${LARGE_ARRAY}); const v = S.has(x);`,
		},
		{
			code: 'const T = { k0: 1, k1: 1, k2: 1, k3: 1, k4: 1, k5: 1, k6: 1, k7: 1, k8: 1, k9: 1, k10: 1, k11: 1, k12: 1, k13: 1, k14: 1, k15: 1, k16: 1 }; const v = T[k];',
		},
		{
			code: 'function a() {} const H = { k0: a, k1: a, k2: a, k3: a, k4: a, k5: a, k6: a, k7: a, k8: a, k9: a, k10: a, k11: a, k12: a, k13: a, k14: a, k15: a, k16: a, k17: a, k18: a, k19: a, k20: a, k21: a, k22: a, k23: a, k24: a }; H[k]();',
		},
	],
	invalid: [
		{
			code: `export const sections = {
				summary: Header, 'summary/settings': Settings, verdicts: Verdicts, cases: Cases,
			} satisfies Record<ReportSection, (props: ReportProps) => JSX.Element>;
			function Header() {} function Settings() {} function Verdicts() {} function Cases() {}`,
			errors: [{ messageId: 'switchExportedHandlers', data: { count: 4 } }],
			output: null,
		},
		{
			code: 'const run = () => 1; const T = { run, stop: function() {} }; export { T as actions };',
			errors: [{ messageId: 'switchExportedHandlers', data: { count: 2 } }],
		},
		{
			code: 'const T = { [-1]() {}, b() {} }; export default T satisfies Record<string, () => void>;',
			errors: [{ messageId: 'switchExportedHandlers', data: { count: 2 } }],
		},
		{
			code: "function run(x: string): void; function run(x: number): void; function run(x: string | number) {} export const T = { [`start`]: run, ['__proto__']() {} };",
			errors: [{ messageId: 'switchExportedHandlers', data: { count: 2 } }],
		},
		{
			code: 'export const T = { a: () => 1, b() {} }; if (Object.hasOwn(T, k)) T[k]();',
			errors: [{ messageId: 'switchExportedHandlers', data: { count: 2 } }],
		},
		{
			code: "const T = { a: { joins: false, spacing: null }, b: { joins: true, spacing: 'join' } } as const; type K = keyof typeof T; function f(k: K) { if (T[k].joins) return T[k]['spacing']; }",
			errors: table('switchValues', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: "const T = new Map([['a', { rank: -1 }], ['b', { rank: 2 }]]); use(T.get(k)?.rank);",
			errors: table('switchValues', '`Map`', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: 'const rank = ({ a: { v: 1 } })[k].v;',
			errors: table('switchValues', 'object', 1, { advice: KEEP_ENTRIES }),
		},
		{
			code: "const DRAFT = 'draft'; enum State { Sent = 'sent' } const T = Object.freeze({ [DRAFT]: makeDraft(), [State.Sent]: makeSent() }); const r = T[k]; returnValue(r.ui.label);",
			errors: table('switchValues', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: 'let live = 1; const original = snapshot(); const T = { a: live, b: original }; live = 2; const { label } = T[k]; use(label);',
			errors: table('switchValues', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: 'const T = { a: { v: 1 }, b: { v: 2 } }; const t = T; let row = t[k]; returnValue(row.v);',
			errors: table('switchValues', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: 'const T = { a: { v: 1 }, b: { v: 2 } }; const v = k in T ? T[k].v : 0;',
			errors: table('switchValues', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: 'const T = { a: build(), b: new Item() }; const v = Object.hasOwn(T, k);',
			errors: table('switchMembership', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: "const key = 'a'; const T = new Map([[key, build()], ['b', new Item()]]); const v = T.has(k);",
			errors: table('switchMembership', '`Map`', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: 'const T = Object.freeze([{ v: 1 }, { v: 2 }] as const); const v = T[k].v;',
			errors: table('switchValues', 'array', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: 'const T = [makeHandler(), () => 2] as const; const v = T[k]();',
			errors: table('switchDispatch', 'array', 2, { advice: KEEP_ENTRIES + KEEP_RECEIVER }),
		},
		{
			code: 'const T = [{ v: 1 }, { v: 2 }]; const v = T[k][0];',
			errors: table('switchValues', 'array', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: "function f(k: string) { return Object.freeze(['a', 'b']).some(s => s === k); }",
			errors: table('switchMembership', 'array', 2),
		},
		{
			code: "const T = ['a', 'b']; function f(k: string) { return T.every(s => k !== s); }",
			errors: table('switchMembership', 'array', 2),
		},
		{
			code: "const T = [{ id: 'a', value: create() }, { id: 'b', value: 2 }]; function f(k: string) { return T.find(row => row.id === k)?.value; }",
			errors: table('switchValues', 'array', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: "const T = [{ id: 'a' }, { id: 'b' }]; function f(k: string) { return T.findIndex(row => row.id === k) >= 0; }",
			errors: table('switchMembership', 'array', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: "const T = ['a', 'b']; const U = T; function f(k: string) { return U.includes(k); }",
			errors: table('switchMembership', 'array', 2),
		},
		{
			code: "const T = ['a']; function f(k: string) { if (T.includes(k)) return 1; if (k === 'b') return 2; } const g = (k: string) => T.includes(k);",
			errors: table('switchMembership', 'array', 1),
		},
		// An inline array tested for membership.
		{
			code: "const v = ['a', 'b'].includes(x);",
			errors: table('switchMembership', 'array', 2),
		},
		// A bound array searched in a function, with `as const`.
		{
			code: "const A = ['a', 'b'] as const; const f = (x: 'a' | 'b') => A.includes(x);",
			errors: table('switchMembership', 'array', 2),
		},
		// An array that ranks a union through `indexOf` and also derives the union type.
		{
			code: "const CLASSES = ['x', 'y', 'z'] as const; type C = (typeof CLASSES)[number]; const rank = (c: C) => CLASSES.indexOf(c);",
			errors: table('switchValues', 'array', 3),
		},
		// `indexOf` compared with `-1` tests membership.
		{
			code: "const A = ['a', 'b']; const has = (x: string) => A.indexOf(x) !== -1;",
			errors: table('switchMembership', 'array', 2),
		},
		{
			code: "const S = new Set(['a', 'b']); const v = S.has(x);",
			errors: table('switchMembership', '`Set`', 2),
		},
		// A `Map` from file extensions to MIME types.
		{
			code: "const TYPES = new Map([['png', 'image/png'], ['txt', 'text/plain']]); const t = TYPES.get(ext);",
			errors: table('switchValues', '`Map`', 2),
		},
		{
			code: 'const T = { a: 1, b: 2 }; const v = T[k];',
			errors: table('switchValues', 'object', 2),
		},
		// A template or a nested operation of constant primitives reads the same string on every evaluation.
		{
			code: `const LIMIT = 256; enum E { A } const T = { a: \`at most \${LIMIT} of \${E.A}\`, b: 'x' + LIMIT + \`y\` }; const v = T[k];`,
			errors: table('switchValues', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: 'const T = { a: 1, b: 2 }; const v = k in T;',
			errors: table('switchMembership', 'object', 2),
		},
		{
			code: 'const T = { a: 1, b: 2 }; const v = Object.hasOwn(T, k);',
			errors: table('switchMembership', 'object', 2),
		},
		// A table of declared handlers whose found handler is called.
		{
			code: 'function a() {} function b() {} const H = { a, b }; H[k]();',
			errors: table('switchDispatch', 'object', 2, { advice: KEEP_ENTRIES + KEEP_RECEIVER }),
		},
		// A guard after a call still belongs to dispatch.
		{
			code: 'const H = { a: () => 1 }; H[k](); if (H[j]) log(j);',
			errors: table('switchDispatch', 'object', 1, { advice: KEEP_ENTRIES }),
		},
		// An `in` test guards the call.
		{
			code: 'const H = { a: () => 1, b: () => 2 }; if (k in H) H[k]();',
			errors: table('switchDispatch', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		// The found handler is called through a `const`.
		{
			code: 'const H = { a: () => 1, b: () => 2 }; const h = H[k]; h();',
			errors: table('switchDispatch', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: "const H = new Map([['a', () => 1], ['b', () => 2]]); H.get(k)?.();",
			errors: table('switchDispatch', '`Map`', 2, { advice: KEEP_ENTRIES }),
		},
		// An array above the `membership` limit becomes a `Set`, and every `.includes` becomes `.has`.
		{
			code: `const A = ${LARGE_ARRAY}; const f = (x: string) => A.includes(x) || A.includes(x + 'x');`,
			output: `const A = new Set(${LARGE_ARRAY}); const f = (x: string) => A.has(x) || A.has(x + 'x');`,
			errors: [{ messageId: 'preferSet', data: { name: 'A' } }],
		},
		// The array argument of a `Set` or `Map` can carry `as const`, and `Object.hasOwn` can sit behind an assertion.
		{
			code: "const S = new Set(['a', 'b'] as const); const v = S.has(x);",
			errors: table('switchMembership', '`Set`', 2),
		},
		{
			code: 'const T = { a: 1, b: 2 }; const v = (Object as ObjectConstructor).hasOwn(T, k);',
			errors: table('switchMembership', 'object', 2),
		},
		{
			code: "const M = new Map([['a', 1], ['b', 2]] as const); const v = M.get(k);",
			errors: table('switchValues', '`Map`', 2),
		},
		{
			code: "const v = new Set(['a', 'b'] satisfies string[]).has(x);",
			errors: table('switchMembership', '`Set`', 2),
		},
		// Inline `Set`, `Map`, and object tables.
		{
			code: "const v = new Set(['a', 'b']).has(x);",
			errors: table('switchMembership', '`Set`', 2),
		},
		{
			code: "const t = new Map([['a', 1], ['b', 2]]).get(k);",
			errors: table('switchValues', '`Map`', 2),
		},
		{
			code: 'const v = ({ a: 1, b: 2 })[k];',
			errors: table('switchValues', 'object', 2),
		},
		{
			code: 'const v = Object.hasOwn({ a: 1, b: 2 }, k);',
			errors: table('switchMembership', 'object', 2),
		},
		{
			code: 'const v = k in { a: 1, b: 2 };',
			errors: table('switchMembership', 'object', 2),
		},
		// A type query of a member reads no entry.
		{
			code: 'const T = { a: 1, b: 2 }; type A = typeof T.a; const v = T[k];',
			errors: table('switchValues', 'object', 2),
		},
		// A type parameter named `Set` names no value, so the global still builds the rewrite.
		{
			code: 'function f<Set>() { const A = [a, b]; return (x: string) => A.includes(x); }',
			output: 'function f<Set>() { const A = new Set([a, b]); return (x: string) => A.has(x); }',
			errors: [{ messageId: 'preferSet', data: { name: 'A' } }],
		},
		// A found value that is exported can be called or read elsewhere, so it is a value read.
		{
			code: 'const H = { a: () => 1, b: () => 2 }; export const h = H[k]; h();',
			errors: table('switchValues', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		// A table exported by name or as the default export stays for other modules too.
		{
			code: "const A = Object.freeze(['a', 'b']); export { A as NAMES }; const f = (x: string) => A.includes(x);",
			errors: exported('A', 2, 'that tests membership'),
		},
		{
			code: 'const T = Object.freeze({ a: 1, b: 2 }); export default T; const v = T[k];',
			errors: exported('T', 2, 'that returns each value'),
		},
		// A `[key, value]` pair of a `Map` can carry `as const`.
		{
			code: "const M = new Map([['a', 1] as const, ['b', 2] as const]); const v = M.get(k);",
			errors: table('switchValues', '`Map`', 2),
		},
		// An exported table stays for other modules, so each lookup of it in this file is reported instead.
		{
			code: "export const CLASSES = Object.freeze(['x', 'y', 'z'] as const); export type C = (typeof CLASSES)[number]; const rank = (c: C) => CLASSES.indexOf(c);",
			errors: exported('CLASSES', 3, 'that returns each value'),
		},
		// Iteration in this file does not keep the lookups of an exported table from being reported.
		{
			code: "export const A = Object.freeze(['a', 'b']); for (const a of A) f(a); const g = (x: string) => A.includes(x);",
			errors: exported('A', 2, 'that tests membership'),
		},
		// The membership test beside a value read is part of the same `switch`, so only the value read is reported.
		{
			code: 'export const M = Object.freeze({ a: 1, b: 2 }); const v = Object.hasOwn(M, k) ? M[k] : 0;',
			errors: [
				{
					messageId: 'switchExportedLookup',
					data: { name: 'M', count: 2, how: 'that returns each value', advice: '' },
					column: 80,
				},
			],
		},
		// The guard of a dispatch call is part of the call's `switch`, so only the call is reported.
		{
			code: 'export const H = Object.freeze({ a: () => 1, b: () => 2 }); if (k in H) H[k]();',
			errors: [
				{
					messageId: 'switchExportedLookup',
					data: {
						name: 'H',
						count: 2,
						how: 'whose cases call each handler',
						advice: KEEP_ENTRIES,
					},
					column: 72,
				},
			],
		},
		// An inline array above the limit has no binding to rewrite.
		{
			code: `const v = ${LARGE_ARRAY}.includes(x);`,
			errors: [{ messageId: 'hoistSet', data: { count: 17, limit: 16 } }],
		},
		// A table with exactly as many entries as the limit is still reported.
		{
			code: 'const T = { k0: 1, k1: 1, k2: 1, k3: 1, k4: 1, k5: 1, k6: 1, k7: 1, k8: 1, k9: 1, k10: 1, k11: 1, k12: 1, k13: 1, k14: 1, k15: 1 }; const v = T[k];',
			errors: table('switchValues', 'object', 16),
		},
		// Comparing `indexOf` with `0` or a positive bound reads the position, not membership.
		{
			code: "const A = ['a', 'b']; const first = (x: string) => A.indexOf(x) === 0;",
			errors: table('switchValues', 'array', 2),
		},
		{
			code: "const A = ['a', 'b']; const later = (x: string) => A.indexOf(x) > 0;",
			errors: table('switchValues', 'array', 2),
		},
		// Membership bounds count on either side of the comparison.
		{
			code: "const A = ['a', 'b']; const has = (x: string) => -1 < A.indexOf(x) && 0 <= A.indexOf(x);",
			errors: table('switchMembership', 'array', 2),
		},
		// A found handler that is only tested before it is called still dispatches.
		{
			code: 'const H = { a: () => 1, b: () => 2 }; H[k] && H[k]();',
			errors: table('switchDispatch', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: 'const H = { a: () => 1, b: () => 2 }; function f(k: string) { const h = H[k]; if (!h) throw new Error(k); h(); }',
			errors: table('switchDispatch', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: "const H = new Map([['a', () => 1]]); const h = H.get(k); if (typeof h === 'function') h();",
			errors: table('switchDispatch', '`Map`', 1, { advice: KEEP_ENTRIES }),
		},
		// An alias or a wrapper call can hold a function, so it counts as a handler.
		{
			code: 'function f1() {} function f2() {} const g1 = f1; const g2 = memoize(f2); const H = { a: g1, b: g2 }; H[k]();',
			errors: table('switchDispatch', 'object', 2, { advice: KEEP_ENTRIES + KEEP_RECEIVER }),
		},
		// A comparison with `undefined` and a conditional test guard a dispatch call too.
		{
			code: 'const H = { a: () => 1, b: () => 2 }; const h = H[k]; if (h === undefined) throw new Error(k); h();',
			errors: table('switchDispatch', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: 'const H = { a: () => 1, b: () => 2 }; const r = H[k] ? H[k]() : 0;',
			errors: table('switchDispatch', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		// `split`, `splice`, and `toArray` return arrays, but their receivers are unknown, so the rewrite is a suggestion.
		{
			code: "const A = s.split(','); const f = (x: string) => A.includes(x);",
			errors: [
				{
					messageId: 'preferSet',
					data: { name: 'A' },
					suggestions: [
						{
							messageId: 'suggestSet',
							data: { name: 'A' },
							output: "const A = new Set(s.split(',')); const f = (x: string) => A.has(x);",
						},
					],
				},
			],
		},
		// A type-only `Set` names no value, so the global still builds the rewrite.
		{
			code: "import type { Set } from 'immutable'; const A = [a, b]; const g = (x: string) => A.includes(x);",
			output: "import type { Set } from 'immutable'; const A = new Set([a, b]); const g = (x: string) => A.has(x);",
			errors: [{ messageId: 'preferSet', data: { name: 'A' } }],
		},
		// Imported and undeclared handlers can be functions, so their table dispatches.
		{
			code: "import { create, remove } from './handlers'; const HANDLERS = { create, remove }; HANDLERS[action](payload);",
			errors: table('switchDispatch', 'object', 2, { advice: KEEP_ENTRIES + KEEP_RECEIVER }),
		},
		{
			code: 'const H = { a: api.create, b: api.remove }; H[k]?.(payload);',
			errors: table('switchDispatch', 'object', 2, { advice: KEEP_ENTRIES + KEEP_RECEIVER }),
		},
		// More guards of a dispatch call: a nullish comparison, a bare test, and a `has` test.
		{
			code: 'const H = { a: () => 1, b: () => 2 }; const h = H[k]; if (h != null) h();',
			errors: table('switchDispatch', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: 'const H = { a: () => 1, b: () => 2 }; if (H[k]) H[k]();',
			errors: table('switchDispatch', 'object', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: "const H = new Map([['a', () => 1], ['b', () => 2]]); if (H.has(k)) H.get(k)();",
			errors: table('switchDispatch', '`Map`', 2, { advice: KEEP_ENTRIES }),
		},
		{
			code: "const S = new Map([['a', 1], ['b', 2]]); const v = S.has(k);",
			errors: table('switchMembership', '`Map`', 2),
		},
		// The membership bounds of `indexOf` with the call on the left.
		{
			code: "const A = ['a', 'b']; const f = (x: string) => A.indexOf(x) > -1 || A.indexOf(x) <= -1 || A.indexOf(x) >= 0 || A.indexOf(x) < 0;",
			errors: table('switchMembership', 'array', 2),
		},
		// A local or imported `Set` would replace the global in the rewrite, so there is none.
		{
			code: "import { Set } from 'immutable'; const A = [a, b]; const g = (x: string) => A.includes(x);",
			output: null,
			errors: [{ messageId: 'preferSet', data: { name: 'A' } }],
		},
		// An array above the limit that is also searched with `indexOf` still becomes a `Set`, without a rewrite.
		{
			code: `const A = ${LARGE_ARRAY}; const f = (x: string) => A.includes(x) || A.indexOf(x) !== -1;`,
			output: null,
			errors: [{ messageId: 'preferSet', data: { name: 'A' } }],
		},
		// `new Array`, `Array.of`, and new-array methods such as `flat` and `with` on a known array build arrays of their own.
		{
			code: 'const A = new Array(a, b); const g = (x: string) => A.includes(x);',
			output: 'const A = new Set(new Array(a, b)); const g = (x: string) => A.has(x);',
			errors: [{ messageId: 'preferSet', data: { name: 'A' } }],
		},
		{
			code: 'const A = Array.of(a, b); const g = (x: string) => A.includes(x);',
			output: 'const A = new Set(Array.of(a, b)); const g = (x: string) => A.has(x);',
			errors: [{ messageId: 'preferSet', data: { name: 'A' } }],
		},
		{
			code: 'const A = [[a], [b]].flat().with(0, c); const g = (x: string) => A.includes(x);',
			output: 'const A = new Set([[a], [b]].flat().with(0, c)); const g = (x: string) => A.has(x);',
			errors: [{ messageId: 'preferSet', data: { name: 'A' } }],
		},
		// A tested value of a table that holds no functions is a value read.
		{
			code: 'const T = { a: 1, b: 0 }; if (T[k]) f();',
			errors: table('switchValues', 'object', 2),
		},
		// A computed `.includes` key keeps its quotes in the rewrite.
		{
			code: "const A = [a, b]; const g = (x: string) => A['includes'](x);",
			output: "const A = new Set([a, b]); const g = (x: string) => A['has'](x);",
			errors: [{ messageId: 'preferSet', data: { name: 'A' } }],
		},
		// `Array.from` builds an array that no other name holds.
		{
			code: 'const A = Array.from(list); const g = (x: string) => A.includes(x);',
			output: 'const A = new Set(Array.from(list)); const g = (x: string) => A.has(x);',
			errors: [{ messageId: 'preferSet', data: { name: 'A' } }],
		},
		// Another name can still change an aliased array or the receiver of `sort`, so the rewrite is a suggestion.
		{
			code: 'const ITEMS = [a, b]; const add = (s: string) => ITEMS.push(s); const KNOWN = ITEMS; const isKnown = (s: string) => KNOWN.includes(s);',
			errors: [
				{
					messageId: 'preferSet',
					data: { name: 'KNOWN' },
					suggestions: [
						{
							messageId: 'suggestSet',
							data: { name: 'KNOWN' },
							output: 'const ITEMS = [a, b]; const add = (s: string) => ITEMS.push(s); const KNOWN = new Set(ITEMS); const isKnown = (s: string) => KNOWN.has(s);',
						},
					],
				},
			],
		},
		{
			code: 'const ORDERED = items.sort(); const g = (x: string) => ORDERED.includes(x);',
			errors: [
				{
					messageId: 'preferSet',
					data: { name: 'ORDERED' },
					suggestions: [
						{
							messageId: 'suggestSet',
							data: { name: 'ORDERED' },
							output: 'const ORDERED = new Set(items.sort()); const g = (x: string) => ORDERED.has(x);',
						},
					],
				},
			],
		},
		// An array of other values searched in a function becomes a `Set`, as does an array computed from a known array.
		{
			code: 'const A = [a, b]; const g = (x: string) => A.includes(x);',
			output: 'const A = new Set([a, b]); const g = (x: string) => A.has(x);',
			errors: [{ messageId: 'preferSet', data: { name: 'A' } }],
		},
		{
			code: 'const A = [a, b].map(f); const g = (x: string) => A.includes(x);',
			output: 'const A = new Set([a, b].map(f)); const g = (x: string) => A.has(x);',
			errors: [{ messageId: 'preferSet', data: { name: 'A' } }],
		},
		// Only the method name says that `list.map(f)` builds an array, so the rewrite is a suggestion.
		{
			code: 'const A = list.map(f); const g = (x: string) => A.includes(x);',
			errors: [
				{
					messageId: 'preferSet',
					data: { name: 'A' },
					suggestions: [
						{
							messageId: 'suggestSet',
							data: { name: 'A' },
							output: 'const A = new Set(list.map(f)); const g = (x: string) => A.has(x);',
						},
					],
				},
			],
		},
		// A type annotation would no longer fit a `Set`, so there is no fix.
		{
			code: 'const A: string[] = list.map(f); for (const x of xs) A.includes(x);',
			output: null,
			errors: [{ messageId: 'preferSet', data: { name: 'A' } }],
		},
	],
});

function table(messageId: string, kind: string, count: number, { advice = '' } = {}) {
	return [{ messageId, data: { table: kind, count, advice } }];
}

const EMPTY_TRAP =
	" The searched value can be `''`, which the string search finds and no character case matches. Add a `case '':` where the code relies on that.";

OXLINT_RULE_TESTER.run('prefer-switch-lookup strings', PREFER_SWITCH_LOOKUP, {
	valid: [
		// Nothing shows that these arguments are single characters, so the searches look for substrings.
		"const v = 'node_modules'.includes(prefix);",
		"const f = (char: string) => 'abc'.includes(char);",
		"const f = (words: string[], i: number) => 'a b c'.includes(words[i]!);",
		"const f = (words: string[]) => 'a b c'.includes(words.at(-1)!);",
		"function f(words: string[]) { for (const word of words) if ('a b c'.includes(word)) return word; }",
		"const f = (unit: 'px' | 'm') => 'px m'.includes(unit);",
		"const f = (unit: 'a' | (string & {})) => 'abc'.includes(unit);",
		// A single literal type names a constant, so the search asks about the text.
		"const f = (comma: ',') => 'a, b'.includes(comma);",
		// A reassigned name can hold another string later.
		"function f(text: string) { let c = text.charAt(0); c += 'b'; return 'abc'.includes(c); }",
		// One substring search, position read, or iteration needs the string itself.
		"const S = 'abc'; const f = (t: string) => S.includes(t.charAt(0)) || S.includes(t);",
		"const S = 'abc'; const f = (t: string) => S.indexOf(t.charAt(0));",
		"const S = 'abc'; const f = (t: string) => S.includes(t.charAt(0)) ? S[i] : S;",
		// A search from a position is no membership test.
		"const v = 'abc'.includes(t.charAt(0), 1);",
		// A string with 25 distinct characters exceeds the `characters` limit.
		"const v = '0123456789abcdefghijklmno'.includes(t.charAt(0));",
		// `charAt` reads half of an emoji, which no case of whole characters matches.
		"const v = 'a😀'.includes(t.charAt(0));",
		"const v = ''.includes(t.charAt(0));",
		// oxlint-disable-next-line no-template-curly-in-string -- The case needs a template with an expression.
		'const v = `ab${c}`.includes(t.charAt(0));',
	],
	invalid: [
		// The 24 characters of this set sit exactly at the limit.
		{
			code: "const v = '0123456789abcdefghijklmn'.includes(t.charAt(0));",
			errors: characters(24, EMPTY_TRAP),
		},
		// An exported string has the same limit, which is higher than that of an array.
		{
			code: "export const ESCAPES = '01234567abefnrtuvx'; const f = (t: string) => ESCAPES.includes(t[0]!);",
			errors: exported('ESCAPES', 18, 'that tests membership'),
		},
		// `charAt` returns `''` past the end.
		{
			code: "const ENDS = ' \\t\\r\\n\"\\'`;,:&<>)]}'; export function endsPath(text: string, at: number) { return at === text.length || ENDS.includes(text.charAt(at)); }",
			output: null,
			errors: characters(16, EMPTY_TRAP),
		},
		// A `const` holds the character, and the string is written at the search.
		{
			code: "const unit = name.charAt(index); const kept = (unit >= 'a' && unit <= 'z') || '_-'.includes(unit);",
			errors: characters(2, EMPTY_TRAP),
		},
		// Repeated characters give one case.
		{ code: "const v = 'aab'.includes(t.charAt(0));", errors: characters(2, EMPTY_TRAP) },
		// An index into a string and a loop over one never read an empty string.
		{
			code: "const f = (text: string, i: number) => 'abc'.includes(text[i]!);",
			errors: characters(3),
		},
		{
			code: "const f = (text: string) => 'abc'.includes(text.at(-1)!);",
			errors: characters(3),
		},
		{
			code: 'function f(text: string) { for (const char of text) if (`abc`.includes(char)) return char; }',
			errors: characters(3),
		},
		// So does a union of single characters, unless it holds the empty string.
		{
			code: "type Sign = '+' | '-'; const f = (sign: Sign) => '+-'.includes(sign);",
			errors: characters(2),
		},
		{
			code: "const f = (sign: '' | '+') => '+-'.includes(sign);",
			errors: characters(2, EMPTY_TRAP),
		},
		// `indexOf` tests membership by the same comparisons as on an array.
		{
			code: "const S = 'abc' as const; const f = (t: string) => S.indexOf(t[0]!) !== -1 || 0 <= S.indexOf(t[1]!);",
			errors: characters(3),
		},
		// Other modules can read an exported string, so only its character searches are reported.
		{
			code: "export const S = 'abc'; const f = (t: string) => S.includes(t[0]!) || S.includes(t);",
			errors: [
				{
					messageId: 'switchExportedLookup',
					data: { name: 'S', count: 3, how: 'that tests membership', advice: '' },
					column: 49,
				},
			],
		},
	],
});

function characters(count: number, advice = '') {
	return [{ messageId: 'switchCharacters', data: { count, advice } }];
}

function exported(name: string, count: number, how: string) {
	return [{ messageId: 'switchExportedLookup', data: { name, count, how, advice: '' } }];
}
