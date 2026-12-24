import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_REPEATED_CHECKS } from './index.ts';

OXLINT_RULE_TESTER.run('no-repeated-checks', NO_REPEATED_CHECKS, {
	valid: [
		"consume(state['a][b']?.x, state.a.b?.y);",
		"if ('a' === 'bstring:c') run(); if ('astring:b' === 'c') next();",
		'function first(a) { if (a === null) return; } function second(a) { if (a === null) return; }',
		'function f() { if (a === null) return; var a = read(); if (a === null) return; }',
		'function f(a) { if (a === null) return; function reset() { a = null; } reset(); if (a === null) return; }',
		"function f(a) { if (typeof a === 'undefined') return; a = read(); if (typeof a === 'undefined') return; }",
		"function f(a) { if (typeof a.x === 'undefined') return; change(a); if (typeof a.x === 'undefined') return; }",
		"function f(a) { if (typeof a === 'undefined') return; consume(a); if (a === null) return; }",
		'function f(x, undefined) { x?.a; if (x === undefined) run(); }',
		'x?.a; if (x === /abc/) run();',
		'ready && x?.a(); !ready && x?.b();',
		'async function f() { await x?.a(); await x?.b(); }',
		'if (ready && x?.a) a(); if (other && x?.b) b();',
		'consume(state.user.address?.city, state.user = next(), state.user.address?.country);',
		'consume(x?.a, [x] = next(), x?.b);',
		'consume(x?.a, ({x} = next()), x?.b);',
		'consume(state.x?.a, delete state.x, state.x?.b);',
		'if (x?.ready) a(); if (!x?.ready) b();',
		'if (x?.kind === 1) a(); if (x?.kind === 2) b();',
		'x?.a?.b;',
		'x?.a; y?.a;',
		'get()?.a; get()?.b;',
		'x?.a; work(); x?.b;',
		'x?.a; x = next(); x?.b;',
		'consume(x?.a, x = next(), x?.b);',
		'if (ready) a(); if (!ready) b();',
		'if (kind === 1) a(); if (kind === 2) b();',
		'if (ready) x?.a; else x?.b;',
		'ready ? x?.a : x?.b;',
		'x?.a; for (const item of list) x?.b(item);',
		'on(() => x?.a); on(() => x?.b);',
		'if(x === null) a(); if(typeof x === "undefined") b();',
		'if(a && b) x(); if(c && b) y();',
		'if(a) a = false; if(a) y();',
		'let name, email; if (typeof user !== "undefined") { name = user.name; email = user.email; }',
	],
	invalid: [
		{
			code: "function f(a: string | undefined) { if (typeof a === 'undefined') return; consume(a); if (typeof a === 'undefined') return; consume(a); }",
			errors: [{ messageId: 'guarded' }],
		},
		{ code: 'x?.a; if ("undefined" === typeof x) run();', errors: [{ messageId: 'repeated' }] },
		{ code: 'x?.a; if (void 0 === x) run();', errors: [{ messageId: 'repeated' }] },
		{
			code: 'export function f(x?: {a:string;b:string}){ const a: string | undefined = x?.a; const b: string | undefined = x?.b; }',
			errors: [
				{
					messageId: 'declarations',
					suggestions: [
						{
							messageId: 'group',
							output: "export function f(x?: {a:string;b:string}){ let a: string | undefined;\nlet b: string | undefined;\nif (typeof x !== 'undefined') {\n\t({ a } = x);\n\t({ b } = x);\n} }",
						},
					],
				},
			],
		},
		{
			code: 'const x = read(); const a: number = x ? b : 1; const b: number = x ? 2 : 3;',
			errors: [{ messageId: 'declarations', suggestions: [] }],
		},
		{
			code: 'const x = read(); if(x) f(); if(x) g();',
			errors: [
				{
					messageId: 'repeated',
					suggestions: [
						{
							messageId: 'group',
							output: 'const x = read(); if (x) {\n\tf();\n\tg();\n}',
						},
					],
				},
			],
		},
		{
			code: 'const x = read(); x?.a(); x?.b(); x?.c();',
			filename: 'example.ts',
			errors: [
				{
					messageId: 'repeated',
					suggestions: [
						{
							messageId: 'group',
							output: "const x = read(); if (x !== null && typeof x !== 'undefined') {\n\tx.a();\n\tx.b();\n\tx.c();\n}",
						},
					],
				},
			],
		},
		{
			code: 'const c = read(); const width = c ? 1920 : 1080; const height = !c ? 1920 : 1080;',
			filename: 'example.ts',
			errors: [
				{
					messageId: 'declarations',
					suggestions: [
						{
							messageId: 'group',
							output: 'const c = read(); let width: number;\nlet height: number;\nif (c) {\n\twidth = 1920;\n\theight = 1080;\n} else {\n\twidth = 1080;\n\theight = 1920;\n}',
						},
					],
				},
			],
		},
		{
			code: 'const user = read(); const a = user?.name; const b = user?.email;',
			filename: 'example.ts',
			errors: [
				{
					messageId: 'declarations',
					suggestions: [
						{
							messageId: 'group',
							output: "const user = read(); let a: NonNullable<typeof user>['name'] | undefined;\nlet b: NonNullable<typeof user>['email'] | undefined;\nif (user !== null && typeof user !== 'undefined') {\n\ta = user.name;\n\tb = user.email;\n}",
						},
					],
				},
			],
		},
		{
			code: 'const c = read(); a = c ? (f(), 1) : 2; b = c ? 3 : 4;',
			filename: 'example.ts',
			errors: [
				{
					messageId: 'repeated',
					suggestions: [
						{
							messageId: 'group',
							output: 'const c = read(); if (c) {\n\ta = (f(), 1);\n\tb = 3;\n} else {\n\ta = 2;\n\tb = 4;\n}',
						},
					],
				},
			],
		},
		{
			code: 'const c = read(); if(c && a) x(); if(c && b) y();',
			filename: 'example.ts',
			errors: [
				{
					messageId: 'repeated',
					suggestions: [
						{
							messageId: 'group',
							output: 'const c = read(); if (c) {\n\tif (a) x();\n\tif (b) y();\n}',
						},
					],
				},
			],
		},
		{
			code: 'const x = read(); x?.a(); /* preserve */ x?.b();',
			filename: 'example.ts',
			errors: [{ messageId: 'repeated', suggestions: [] }],
		},
		{
			code: 'const x = read(); render(x?.a, x?.b);',
			filename: 'example.ts',
			errors: [{ messageId: 'repeated', suggestions: [] }],
		},
		{
			code: 'const x = read(); x?.a(); x?.b(); consume(x?.c);',
			filename: 'example.ts',
			errors: [{ messageId: 'repeated', suggestions: [] }],
		},
		{
			code: 'let x = read(); x?.a(); x?.b(); x = next();',
			filename: 'example.ts',
			errors: [{ messageId: 'repeated', suggestions: [] }],
		},
		{
			code: "const x = read(); x?.a(); if(typeof x !== 'undefined') x.b();",
			filename: 'example.ts',
			errors: [{ messageId: 'repeated', suggestions: [] }],
		},
		{ code: 'x?.fn?.(); x?.fn?.(); x?.fn?.();', errors: [{ messageId: 'repeated' }] },
		{ code: 'if(x?.flag) a(); if(x?.flag) b();', errors: [{ messageId: 'repeated' }] },
		{
			code: 'const city = user.address?.city; const country = user?.address?.country;',
			errors: [{ messageId: 'declarations' }],
		},
		{
			code: 'a=x===null?0:1;b=x?.z;c=typeof x==="undefined"?0:1;d=x?.w;',
			errors: [{ messageId: 'repeated' }],
		},
		{
			code: 'const a = x?.a; const b = x?.b;',
			errors: [{ messageId: 'declarations', data: { condition: 'x' } }],
		},
		{
			code: 'const a = c ? 1 : 2; const b = !c ? 3 : 4;',
			errors: [{ messageId: 'declarations', data: { condition: 'c' } }],
		},
		{
			code: 'x?.a(); /* keep */ x?.b(); x?.c();',
			errors: [{ messageId: 'repeated', column: 19 }],
		},
		{ code: 'render(x?.[key],x?.name);', errors: [{ messageId: 'repeated' }] },
		{ code: 'fn?.(1);fn?.(2);', errors: [{ messageId: 'repeated' }] },
		{
			code: 'function f(){return {city:x?.address?.city,country:x?.address?.country}}',
			errors: [{ messageId: 'repeated' }],
		},
		{ code: 'a = x?.a ?? 1; b = x?.b ?? 2;', errors: [{ messageId: 'repeated' }] },
		{ code: 'a=x?.a; b=x ?? fallback;', errors: [{ messageId: 'repeated' }] },
		{
			code: 'x?.a(); if(typeof x !== "undefined") x.b();',
			errors: [{ messageId: 'repeated' }],
		},
		{
			code: 'if (a && b) x(); if(a && c) y();',
			errors: [{ messageId: 'repeated', data: { condition: 'a' } }],
		},
		{
			code: 'if (x?.active === true && x?.verified === true) run();',
			errors: [{ messageId: 'repeated' }],
		},
		{
			code: 'a = kind === 1 ? x : y; b = 1 !== kind ? y : x;',
			errors: [{ messageId: 'repeated' }],
		},
		{ code: 'for(;;){ if (ready) a(); if (ready) b(); }', errors: [{ messageId: 'repeated' }] },
		{ code: 'this.logger?.a(); this.logger?.b();', errors: [{ messageId: 'repeated' }] },
	],
});

UNTYPED_RULE_TESTER.run('no-repeated-checks', eslintRule(NO_REPEATED_CHECKS), {
	valid: ['x?.a; x ? b() : c();'],
	invalid: [
		{
			code: 'const x = read(); x?.a(); x?.b(); x?.c();',
			filename: 'example.ts',
			errors: [
				{
					messageId: 'repeated',
					suggestions: [
						{
							messageId: 'group',
							output: "const x = read(); if (x !== null && typeof x !== 'undefined') {\n\tx.a();\n\tx.b();\n\tx.c();\n}",
						},
					],
				},
			],
		},
		{ code: 'x?.a(); x?.b();', errors: [{ messageId: 'repeated' }] },
	],
});
