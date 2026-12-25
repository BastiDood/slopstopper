import {
	SVELTE_RULE_TESTER,
	eslintRule,
	UNTYPED_RULE_TESTER,
} from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { REQUIRE_CONSTANT_CASE } from './index.ts';

const ERRORS = [{ messageId: 'rename' }];

OXLINT_RULE_TESTER.run('require-constant-case', REQUIRE_CONSTANT_CASE, {
	valid: [
		'const MAX_ATTEMPTS = 3; use(MAX_ATTEMPTS);',
		'const SHA256 = "sha256"; use(SHA256);',
		// The name of an export can be a contract with a framework.
		'export const prerender = true;',
		'const runtime = "nodejs"; export { runtime };',
		'let attempts = 0; ++attempts;',
		'function run() { const limit = 3; return limit; }',
		'{ const limit = 3; use(limit); }',
		'const size = read(); const double = size * 2; use(double);',
		'const options = { limit: read() }; const items = [1, ...rest]; const schema = z.string(); use(options, items, schema);',
		'const helper = () => 1; use(helper);',
		'import { Symbol } from "./symbol"; const token = Symbol("a"); use(token);',
	],
	invalid: [
		{
			code: 'const maxAttempts = 3; function run() { return { maxAttempts, limit: maxAttempts }; }',
			output: 'const MAX_ATTEMPTS = 3; function run() { return { maxAttempts: MAX_ATTEMPTS, limit: MAX_ATTEMPTS }; }',
			errors: ERRORS,
		},
		{
			code: 'const HTTPHost = "localhost" as const; type Host = typeof HTTPHost;',
			output: 'const HTTP_HOST = "localhost" as const; type Host = typeof HTTP_HOST;',
			errors: ERRORS,
		},
		{
			code: 'const day_ms = 24 * 60 * 60_000; use(day_ms);',
			output: 'const DAY_MS = 24 * 60 * 60_000; use(DAY_MS);',
			errors: ERRORS,
		},
		{
			code: 'const offset = -1; use(offset);',
			output: 'const OFFSET = -1; use(OFFSET);',
			errors: ERRORS,
		},
		{
			code: 'const word = /word/gu; use(word);',
			output: 'const WORD = /word/gu; use(WORD);',
			errors: ERRORS,
		},
		{
			code: 'const token = Symbol.for("a"); use(token);',
			output: 'const TOKEN = Symbol.for("a"); use(TOKEN);',
			errors: ERRORS,
		},
		{
			code: 'const options = { limit: 3, sizes: [1, 2] }; use(options);',
			output: 'const OPTIONS = { limit: 3, sizes: [1, 2] }; use(OPTIONS);',
			errors: ERRORS,
		},
		// The new name is taken in the module, in a scope that reads the constant, or by a global.
		{
			code: 'const limit = 3; const LIMIT = read(); use(limit, LIMIT);',
			output: null,
			errors: ERRORS,
		},
		{
			code: 'const limit = 3; function run(LIMIT) { return limit; }',
			output: null,
			errors: ERRORS,
		},
		{ code: 'const limit = 3; use(limit, LIMIT);', output: null, errors: ERRORS },
		{ code: 'const limit = 3; eval("limit");', output: null, errors: ERRORS },
	],
});

UNTYPED_RULE_TESTER.run('require-constant-case', eslintRule(REQUIRE_CONSTANT_CASE), {
	valid: ['export const maxAttempts = 3;'],
	invalid: [
		{
			code: 'const maxAttempts = 3; use(maxAttempts);',
			output: 'const MAX_ATTEMPTS = 3; use(MAX_ATTEMPTS);',
			errors: ERRORS,
		},
	],
});

SVELTE_RULE_TESTER.run('require-constant-case', eslintRule(REQUIRE_CONSTANT_CASE), {
	valid: [
		{
			filename: 'component.svelte',
			code: '<script lang="ts">const title = "Home";</script><h1>{title}</h1>',
		},
	],
	invalid: [],
});
