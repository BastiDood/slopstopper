import { eslintRule, TYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';

import { NO_REPEATED_CHECKS } from './index.ts';

TYPED_RULE_TESTER.run('no-repeated-checks', eslintRule(NO_REPEATED_CHECKS), {
	valid: ['declare const x: string | null; x?.length; x ? 1 : 2;'],
	invalid: [
		{
			code: 'export function f(x: {a():void;b():void} | null){ x?.a(); x?.b(); }',
			errors: [
				{
					messageId: 'repeated',
					suggestions: [
						{
							messageId: 'group',
							output: 'export function f(x: {a():void;b():void} | null){ if (x !== null) {\n\tx.a();\n\tx.b();\n} }',
						},
					],
				},
			],
		},
		{
			code: 'declare const x: {a:number} | null; x?.a; x ? 1 : 2;',
			errors: [{ messageId: 'repeated' }],
		},
	],
});
