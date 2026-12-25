import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { PREFER_CLASS_CONDITIONS } from './index.ts';

const OBJECT = [{ messageId: 'object' }];
const TERNARY = [{ messageId: 'ternary' }];
const VARIANTS = [{ messageId: 'variants' }];

OXLINT_RULE_TESTER.run('prefer-class-conditions', PREFER_CLASS_CONDITIONS, {
	valid: [
		'cn("a", { b: open });',
		'cn(open ? "a" : "b");',
		'cn({ a: open, b: active });',
		'cn({ a: kind === "x", b: size === "y" });',
		'other(open ? "a" : null);',
		// An object key would turn a missing class into the name `undefined`.
		'cn(open ? className : null, open && className);',
		'cn(first || "a");',
	],
	invalid: [
		{ code: 'cn("a", open ? "b" : null);', output: 'cn("a", { "b": open });', errors: OBJECT },
		{ code: 'cn(open ? "b" : "");', output: 'cn({ "b": open });', errors: OBJECT },
		{ code: 'cn(open ? "b" : undefined);', output: 'cn({ "b": open });', errors: OBJECT },
		{ code: 'cn(a.open && "b");', output: 'cn({ "b": a.open });', errors: OBJECT },
		{ code: 'cn(open ? null : "b");', output: 'cn({ "b": !open });', errors: OBJECT },
		{ code: 'cn(!open ? null : "b");', output: 'cn({ "b": open });', errors: OBJECT },
		{ code: 'cn(x === 1 ? null : "b");', output: 'cn({ "b": x !== 1 });', errors: OBJECT },
		{ code: 'cn(x > 1 ? null : "b");', output: 'cn({ "b": !(x > 1) });', errors: OBJECT },
		{
			code: 'const B = "b"; cn(open ? B : null);',
			output: 'const B = "b"; cn({ [B]: open });',
			errors: OBJECT,
		},
		{ code: 'cn(open ? "b" /* why */ : null);', output: null, errors: OBJECT },
		{
			code: 'cn({ a: open, "b c": !open });',
			output: 'cn(open ? \'a\' : "b c");',
			errors: TERNARY,
		},
		{ code: 'cn({ a: !open, b: open });', output: "cn(open ? 'b' : 'a');", errors: TERNARY },
		{
			code: 'cn({ a: x === 1, b: x !== 1 });',
			output: "cn(x === 1 ? 'a' : 'b');",
			errors: TERNARY,
		},
		{ code: 'cn({ a: open }, { b: !open });', output: null, errors: TERNARY },
		{ code: 'cn({ a: open, b: !open, c: active });', output: null, errors: TERNARY },
		{ code: 'cn({ a: s === LOW, b: s === HIGH });', output: null, errors: VARIANTS },
	],
});

UNTYPED_RULE_TESTER.run('prefer-class-conditions', eslintRule(PREFER_CLASS_CONDITIONS), {
	valid: ['cn("a", { b: open });'],
	invalid: [{ code: 'cn(open ? "b" : null);', output: 'cn({ "b": open });', errors: OBJECT }],
});
