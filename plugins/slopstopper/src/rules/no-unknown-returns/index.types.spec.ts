import { eslintRule, TYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';

import { NO_UNKNOWN_RETURNS } from './index.ts';

TYPED_RULE_TESTER.run('no-unknown-returns', eslintRule(NO_UNKNOWN_RETURNS), {
	valid: [
		'function check(value: unknown) { if (typeof value !== "string") throw Error(); return value; }',
		'function read(value: unknown) { return typeof value === "string" ? value : "missing"; }',
		'function read<T extends unknown>(value: T) { return value; }',
		'async function read<T>(value: T) { return value; }',
		'declare function load(): any; const read = () => load();',
		'declare function load(): never; const read = () => load();',
	],
	invalid: [
		{
			code: 'const read = (items: Map<string, unknown>) => items.get("key");',
			errors: [{ messageId: 'inferredUnknown', data: { function: '`read`' } }],
		},
		{
			code: 'const read = async (input: unknown) => input;',
			errors: [{ messageId: 'inferredUnknown', data: { function: '`read`' } }],
		},
	],
});
