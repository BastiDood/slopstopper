import { eslintRule, TYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';

import { NO_DILUTED_NARROWING } from './index.ts';

TYPED_RULE_TESTER.run('no-diluted-narrowing', eslintRule(NO_DILUTED_NARROWING), {
	valid: [
		{
			name: 'the type has nothing to narrow',
			code: 'export function ready({ value }: { value: string }, ok: boolean) { return value !== null && ok; }',
		},
		{
			name: 'the result is no boolean',
			code: 'export function label({ value }: { value: string | null }, name: string) { return value !== null && name; }',
		},
		{
			name: 'the property holds a plain string',
			code: "function isRoot(node: { name: string }, ok: boolean) { return node.name === 'root' && ok; } declare const node: { name: string }; if (isRoot(node, true) && node.name === 'root') node.name.trim();",
		},
		{
			name: 'the check leaves `undefined`',
			code: 'interface E { value?: string | null } function ready(e: E, ok: boolean) { return e.value !== null && ok; } export function run(e: E) { return ready(e, true) ? e.value?.length : 0; }',
		},
		{
			name: 'an asynchronous function resolves to no boolean',
			code: 'export async function label({ value }: { value: string | null }, name: Promise<string>) { return value !== null && (await name); }',
		},
	],
	invalid: [
		{
			code: 'interface E { value?: string | null } function ready(e: E, ok: boolean) { return e.value !== null && e.value !== undefined && ok; } export function run(e: E) { return ready(e, true) ? e.value?.length : 0; }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			code: 'export async function ready({ value }: { value: string | null }, ok: Promise<boolean>) { return value !== null && (await ok); }',
			errors: [{ messageId: 'combined' }],
		},
		{
			code: 'export function ready({ value }: { value: string | null }, ok: boolean) { return value !== null && ok; }',
			errors: [{ messageId: 'combined' }],
		},
		{
			code: "type Shape = { kind: 'circle'; radius: number } | { kind: 'dot' }; function canDraw(shape: Shape, ok: boolean) { return shape.kind === 'circle' && ok; } export function draw(shape: Shape) { if (canDraw(shape, true) && shape.kind === 'circle') return shape.radius; }",
			errors: [{ messageId: 'repeated' }],
		},
	],
});
