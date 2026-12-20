import { eslintRule, TYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';

import { REQUIRE_ARRAY_REST } from './index.ts';

TYPED_RULE_TESTER.run('require-array-rest', eslintRule(REQUIRE_ARRAY_REST), {
	valid: [
		'const [first]: [number,number] = [1,2];',
		'const [first]=[1,2] as const;',
		'declare const xs: [number] | [number,number]; const [x]=xs;',
		'declare const rows: number[][]; for(const [x,...rest] of rows) {}',
		'declare const result: [number[],number]; const [[first],count]=result;',
	],
	invalid: [
		'const [first] = [1,2];',
		'let a: number; declare const xs: number[]; [a]=xs;',
		'declare const rows: number[][]; for(const [x] of rows) {}',
		'declare function load(): readonly number[]; const [x]=load();',
		'function f<T extends string[]>([x]: T) {}',
		'declare const xs: string[] | [string]; const [a]=xs;',
	].map(code => ({ code, errors: [{ messageId: 'rest' }] })),
});
