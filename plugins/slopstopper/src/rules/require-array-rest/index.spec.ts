import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { REQUIRE_ARRAY_REST } from './index.ts';

OXLINT_RULE_TESTER.run('require-array-rest', REQUIRE_ARRAY_REST, {
	valid: [
		'const [a, , b, ...tail] = [1,2,3];',
		'const [a] = [1,2] as const;',
		'function f([a]: readonly [number, ...number[]]) {}',
		'function f([[a], b]: [number[],number]) {}',
		'const [a] = "hello";',
		'const [a] = unknownSource();',
	],
	invalid: [
		'const [a] = [1,2];',
		'function f([a,,b=3]: readonly number[]) {}',
		'type Items = string[]; function f([,b]: Items) {}',
		'let a; const xs=[1]; [a]=xs;',
		'function f([a]=[1]) {}',
		'const [a,,,] = [1,2,3];',
	].map(code => ({ code, errors: [{ messageId: 'rest' }] })),
});
