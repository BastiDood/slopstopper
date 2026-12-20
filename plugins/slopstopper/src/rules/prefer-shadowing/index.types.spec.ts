import {
	SVELTE_RULE_TESTER,
	eslintRule,
	UNTYPED_RULE_TESTER,
} from '#testing/eslint-rule-tester.ts';

import { PREFER_SHADOWING } from './index.ts';

UNTYPED_RULE_TESTER.run('prefer-shadowing', eslintRule(PREFER_SHADOWING), {
	valid: [
		'const id = 1; function f({id: innerId}: Row) { type Outer = typeof id; return innerId; }',
		'const id = 1; function f({id: innerId}: Row) { return (id: number) => innerId; }',
		'import type {id} from "./data"; function f({id: innerId}: Row) {}',
	],
	invalid: [
		{
			code: 'const id = 1; function f({id: innerId}: Row) { type Local = typeof innerId; return {innerId}; }',
			output: 'const id = 1; function f({id}: Row) { type Local = typeof id; return {innerId: id}; }',
			errors: [{ messageId: 'shadow' }],
		},
		{
			filename: 'view.tsx',
			code: 'const id = 1; function f({id: innerId}: Row) { return <Card id={innerId} />; }',
			output: 'const id = 1; function f({id}: Row) { return <Card id={id} />; }',
			errors: [{ messageId: 'shadow' }],
		},
	],
});

SVELTE_RULE_TESTER.run('prefer-shadowing', eslintRule(PREFER_SHADOWING), {
	valid: [],
	invalid: [
		{
			filename: 'List.svelte',
			code: '<script lang="ts">const user = a;</script>{#each rows as {user:innerUser}}<Card {innerUser} />{/each}',
			output: null,
			errors: [{ messageId: 'shadow', suggestions: 0 }],
		},
	],
});
