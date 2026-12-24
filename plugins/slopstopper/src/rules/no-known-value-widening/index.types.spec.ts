import { eslintRule, TYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';

import { NO_KNOWN_VALUE_WIDENING } from './index.ts';

TYPED_RULE_TESTER.run('no-known-value-widening', eslintRule(NO_KNOWN_VALUE_WIDENING), {
	valid: [
		'function read(get: () => unknown) { const raw: unknown = get(); return raw; }',
		'declare function get(): any; const raw: unknown = get();',
		'declare function get(): never; const raw: unknown = get();',
	],
	invalid: [
		{
			code: 'const make = () => ({ id: 1 }); const raw: unknown = make();',
			errors: [
				{
					messageId: 'erasedType',
					data: { type: 'unknown', subject: '`raw`', value: 'make()' },
				},
			],
		},
	],
});
