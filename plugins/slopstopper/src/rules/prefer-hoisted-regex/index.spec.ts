import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { PREFER_HOISTED_REGEX } from './index.ts';

OXLINT_RULE_TESTER.run('prefer-hoisted-regex', PREFER_HOISTED_REGEX, {
	valid: [
		'const WORD = /word/iu; const matches = s => WORD.test(s);',
		'const next = s => /word/gu.exec(s);',
		'function scan() { const pattern = /word/iy; return pattern; }',
		'class C { static pattern = /word/u; }',
		'for (const pattern = /word/u; ready();) use(pattern);',
		'for (const pattern of [/word/u]) use(pattern);',
	],
	invalid: [
		{
			code: 'function isSuffixGlob(pattern) { return /^abc$/u.test(pattern); }',
			errors: [{ messageId: 'hoist' }],
		},
		{ code: 'items.filter(s => /word/iu.test(s));', errors: [{ messageId: 'hoist' }] },
		{
			code: 'function parse(s, pattern = /x/u) { return s.split(pattern); }',
			errors: [{ messageId: 'hoist' }],
		},
		{
			code: 'for (const s of items) use(s.replace(/x/u, ""));',
			errors: [{ messageId: 'hoist' }],
		},
		{ code: 'for (; /x/u.test(read());) run();', errors: [{ messageId: 'hoist' }] },
		{ code: 'class C { pattern = /x/u; }', errors: [{ messageId: 'hoist' }] },
		{
			code: 'function f() { for (const x of [/x/u]) use(x); }',
			errors: [{ messageId: 'hoist' }],
		},
	],
});

UNTYPED_RULE_TESTER.run('prefer-hoisted-regex', eslintRule(PREFER_HOISTED_REGEX), {
	valid: ['const scan = (s: string) => /word/gy.exec(s);'],
	invalid: [
		{ code: 'const check = (s: string) => /word/u.test(s);', errors: [{ messageId: 'hoist' }] },
	],
});
