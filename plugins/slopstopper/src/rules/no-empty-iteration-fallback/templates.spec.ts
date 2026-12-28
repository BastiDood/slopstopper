import {
	eslintRule,
	SVELTE_RULE_TESTER,
	UNTYPED_RULE_TESTER,
} from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_OPTIONAL_TEMPLATE_ITERATION } from './templates.ts';

const TSX = { languageOptions: { parserOptions: { lang: 'tsx' } } } as const;

OXLINT_RULE_TESTER.run('no-optional-template-iteration', NO_OPTIONAL_TEMPLATE_ITERATION, {
	valid: [
		{
			code: "import { For } from './components'; import * as Other from './other'; <><For each={maybeRows ?? []} /><Other.Index each={maybeRows ?? []} /></>;",
			...TSX,
		},
		{
			code: "import { For as Rows } from 'solid-js'; import * as Solid from 'solid-js'; function List(Rows, Solid, Index) { return <><Rows each={maybeRows ?? []} /><Solid.For each={maybeRows ?? []} /><Index each={maybeRows ?? []} /></>; }",
			...TSX,
		},
		{
			code: "import { Show as For } from 'solid-js'; <><For each={maybeRows ?? []} /><Index each={rows} fallback={fallback ?? []} /><List each={maybeRows ?? []} /></>;",
			...TSX,
		},
	],
	invalid: [
		{
			code: '<For each={data?.enabled && rows} />;',
			...TSX,
			errors: [{ messageId: 'solid', data: { value: 'data' } }],
		},
		{
			code: '<For each={preview ? data?.rows : other} />;',
			...TSX,
			errors: [{ messageId: 'solid', data: { value: 'data' } }],
		},
		{
			code: '<For each={enabled && (data?.items ?? [])} />;',
			...TSX,
			errors: [{ messageId: 'solid' }],
		},
		{
			code: '<><For each={maybeRows ?? []} /><Index each={maybeRows || []} /></>;',
			...TSX,
			errors: [{ messageId: 'solid' }, { messageId: 'solid' }],
		},
		{
			code: "import { For as Rows } from 'solid-js'; import * as Solid from 'solid-js'; <><Rows each={maybeRows ?? []} /><Solid.Index each={ready ? rows : []} /></>;",
			...TSX,
			errors: [{ messageId: 'solid' }, { messageId: 'solid' }],
		},
	],
});

UNTYPED_RULE_TESTER.run(
	'no-optional-template-iteration',
	eslintRule(NO_OPTIONAL_TEMPLATE_ITERATION),
	{
		valid: [],
		invalid: [
			{
				code: "import { Index } from 'solid-js'; const entries = payload?.rows ?? []; <Index each={entries} />;",
				filename: 'List.tsx',
				errors: [{ messageId: 'solid' }],
			},
		],
	},
);

SVELTE_RULE_TESTER.run(
	'no-optional-template-iteration',
	eslintRule(NO_OPTIONAL_TEMPLATE_ITERATION),
	{
		valid: [
			{
				code: '{#each rows as row (row.key ?? [])}{row.content ?? []}{/each}',
				filename: 'List.svelte',
			},
			{
				code: '{#each rows ?? [defaultRow] as row}{row}{/each}',
				filename: 'List.svelte',
			},
		],
		invalid: [
			{
				code: '<script>const rows = data?.items ?? [];</script>{#each rows as rows}{rows}{/each}',
				filename: 'List.svelte',
				errors: [{ messageId: 'svelte' }],
			},
			{
				code: '{#each getRows() ?? [] as row}{row}{:else}No rows{/each}',
				filename: 'List.svelte',
				errors: [{ messageId: 'svelte' }],
			},
			{
				code: '{#each rows || [] as row (row.id)}{row.label}{/each}',
				filename: 'List.svelte',
				errors: [{ messageId: 'svelte' }],
			},
			{
				code: '{#each ready ? rows : []}<div />{/each}',
				filename: 'List.svelte',
				errors: [{ messageId: 'svelte' }],
			},
			{
				code: '<script lang="ts">let { data } = $props(); const rows = $derived(data.rows ?? []);</script>{#each rows as row}{row}{/each}',
				filename: 'List.svelte',
				errors: [{ messageId: 'svelte' }],
			},
		],
	},
);
