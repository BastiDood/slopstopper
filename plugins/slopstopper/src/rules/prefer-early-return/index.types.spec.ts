import { eslintRule, TYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';

import { PREFER_EARLY_RETURN } from './index.ts';

const DECLARATIONS =
	'declare function fail(): never; declare function run(): void; declare function read(): Promise<never>;';

TYPED_RULE_TESTER.run('prefer-early-return', eslintRule(PREFER_EARLY_RETURN), {
	valid: [
		"function f(x: string | null | undefined) { return typeof x === 'string' ? x : 'other'; }",
		// A call that returns `void` does not exit.
		lines(
			DECLARATIONS,
			'function f(x: boolean) {',
			'\tif (x) {',
			'\t\trun();',
			'\t\trun();',
			'\t\treturn 1;',
			'\t}',
			'\trun();',
			'}',
		),
	],
	invalid: [
		{
			code: "type Maybe = string | undefined; function f(x: Maybe) { return typeof x === 'string' ? x : 'none'; }",
			errors: [{ messageId: 'missingFirst' }],
		},
		// The type checker proves that two strings compare without `NaN`, so `s > t` flips. That tips the chain into
		// reading better inverted.
		{
			code: 'function f(a: number, b: boolean, s: string, t: string) { if (a !== 1 || !b || s > t) return 1; return 2; }',
			output: 'function f(a: number, b: boolean, s: string, t: string) { return a === 1 && b && s <= t ? 2 : 1; }',
			errors: [ternary('a !== 1 || !b || s > t')],
		},
		// Two numbers can be `NaN`, so `x > y` keeps its place and the chain is not inverted.
		{
			code: 'function f(a: number, b: boolean, x: number, y: number) { if (a !== 1 || !b || x > y) return 1; return 2; }',
			output: 'function f(a: number, b: boolean, x: number, y: number) { return a !== 1 || !b || x > y ? 1 : 2; }',
			errors: [ternary('a !== 1 || !b || x > y')],
		},
		// With type information, a call that returns `never` exits. A guard that ends in one gets no fix. TypeScript narrows
		// after the call only when the function has an explicit type annotation.
		{
			code: lines(
				DECLARATIONS,
				'function f(x: boolean) {',
				'\tif (x) {',
				'\t\trun();',
				'\t\trun();',
				'\t\treturn 1;',
				'\t}',
				'\tfail();',
				'}',
			),
			output: null,
			errors: [shorter('x', 3, 1)],
		},
		// So does an awaited call of a promise that never resolves, at the end of the branch.
		{
			code: lines(
				DECLARATIONS,
				'async function f(x: boolean) {',
				'\tif (x) {',
				'\t\trun();',
				'\t\trun();',
				'\t\tawait read();',
				'\t}',
				'\treturn 0;',
				'}',
			),
			output: lines(
				DECLARATIONS,
				'async function f(x: boolean) {',
				'\tif (!x) return 0;',
				'\trun();',
				'\trun();',
				'\tawait read();',
				'}',
			),
			errors: [shorter('x', 3, 1)],
		},
	],
});

function ternary(test: string) {
	return { messageId: 'ternaryExit', data: { test, keyword: 'return' } };
}

function lines(...parts: string[]) {
	return parts.join('\n');
}

function shorter(test: string, branchLines: number, tailLines: number) {
	return {
		messageId: 'shorterBranchFirst',
		data: { test, branchLines: String(branchLines), tailLines: String(tailLines) },
	};
}
