import { eslintRule, TYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';

import { NO_EMPTY_ITERATION_FALLBACK } from './index.ts';
import { NO_OPTIONAL_TEMPLATE_ITERATION } from './templates.ts';

TYPED_RULE_TESTER.run('no-empty-iteration-fallback', eslintRule(NO_EMPTY_ITERATION_FALLBACK), {
	valid: [],
	invalid: [
		{
			code: 'async function run(rows?:number[]){for await(const row of rows ?? []) use(row);}',
			errors: [{ messageId: 'iterationFallback', suggestions: [] }],
		},
		{
			code: 'declare const rows: number[] | undefined; for (const row of rows ?? []) use(row);',
			errors: [
				{
					messageId: 'iterationFallback',
					suggestions: [
						{
							messageId: 'guardLoop',
							output: "declare const rows: number[] | undefined; if (typeof rows !== 'undefined') { for (const row of rows) use(row); }",
						},
					],
				},
			],
		},
		{
			code: 'declare const result: { items: number[] } | undefined; for (const item of result?.items ?? []) use(item);',
			errors: [
				{
					messageId: 'iterationFallback',
					data: { fallback: 'result?.items ?? []', value: 'result' },
				},
			],
		},
		{
			code: 'declare const result: { items?: number[] } | null; for (const item of result?.items?.map(x => x) ?? []) use(item);',
			errors: [
				{
					messageId: 'iterationFallback',
					data: { fallback: 'result?.items?.map(x => x) ?? []', value: 'result' },
				},
			],
		},
		{
			code: 'function run(result?: { items?: number[] }) { if (result === undefined) return; for (const item of result?.items?.map(x => x) ?? []) use(item); }',
			errors: [
				{
					messageId: 'iterationFallback',
					data: { fallback: 'result?.items?.map(x => x) ?? []', value: 'result?.items' },
				},
			],
		},
	],
});

TYPED_RULE_TESTER.run(
	'no-optional-template-iteration',
	eslintRule(NO_OPTIONAL_TEMPLATE_ITERATION),
	{
		valid: [
			{
				code: 'declare const loose: any; declare const mystery: unknown; <><For each={loose} /><For each={mystery} /></>;',
				filename: 'view.tsx',
			},
			{
				code: 'function view(items?: readonly number[]) { if (items === undefined) return; return <For each={items} />; }',
				filename: 'view.tsx',
			},
			{
				code: 'declare const result: { items: readonly number[] }; <For each={result?.items} />;',
				filename: 'view.tsx',
			},
			{
				code: 'declare function load(category?: string): number[]; declare const filter: { category: string } | null; <For each={load(filter?.category)} />;',
				filename: 'view.tsx',
			},
		],
		invalid: [
			{
				code: 'declare const items: readonly number[] | null; <For each={items} />;',
				filename: 'view.tsx',
				errors: [{ messageId: 'solid', data: { value: 'items' } }],
			},
			{
				code: 'declare function load(): readonly number[] | undefined; <For each={load()} />;',
				filename: 'view.tsx',
				errors: [{ messageId: 'solid', data: { value: 'load()' } }],
			},
		],
	},
);
