import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { PREFER_DISCRIMINATED_UNION } from './index.ts';

const VALIBOT = 'import * as v from "valibot";';
const ZOD = 'import { z } from "zod";';

OXLINT_RULE_TESTER.run('prefer-discriminated-union', PREFER_DISCRIMINATED_UNION, {
	valid: [
		`${VALIBOT} v.union([v.string(), v.number()]);`,
		`${VALIBOT} v.variant("type", [v.object({ type: v.literal("a") }), v.object({ type: v.literal("b") })]);`,
		// No property tells every option apart.
		`${VALIBOT} v.union([v.object({ type: v.literal("a") }), v.object({ type: v.literal("a") })]);`,
		`${VALIBOT} v.union([v.object({ type: v.literal("a") }), v.object({ kind: v.literal("b") })]);`,
		`${VALIBOT} v.union([v.object({ type: v.literal("a") }), v.object({ type: v.string() })]);`,
		`${VALIBOT} v.union([v.object({ type: v.literal("a") }), v.object({ type: v.literal("b") }), v.null()]);`,
		// The spread can replace the tag.
		`${VALIBOT} v.union([v.object({ type: v.literal("a"), ...rest }), v.object({ type: v.literal("b") })]);`,
		// Two enums can hold the same value.
		`${VALIBOT} v.union([v.object({ type: v.literal(A.X) }), v.object({ type: v.literal(B.Y) })]);`,
		'import * as v from "other"; v.union([v.object({ type: v.literal("a") }), v.object({ type: v.literal("b") })]);',
		`${ZOD} z.union([z.object({ type: z.literal("a") }), z.object({ type: z.literal("b").optional() })]);`,
	],
	invalid: [
		{
			code: `${VALIBOT} v.union([v.object({ type: v.literal("a") }), v.object({ type: v.literal("b") })]);`,
			errors: [
				{
					messageId: 'discriminate',
					suggestions: [
						{
							messageId: 'rewrite',
							output: `${VALIBOT} v.variant("type", [v.object({ type: v.literal("a") }), v.object({ type: v.literal("b") })]);`,
						},
					],
				},
			],
		},
		{
			// A parenthesized optional chain wraps the callee.
			code: `${VALIBOT} (v?.union)([v.object({ type: v.literal("a") }), v.object({ type: v.literal("b") })]);`,
			errors: [
				{
					messageId: 'discriminate',
					suggestions: [
						{
							messageId: 'rewrite',
							output: `${VALIBOT} (v?.variant)("type", [v.object({ type: v.literal("a") }), v.object({ type: v.literal("b") })]);`,
						},
					],
				},
			],
		},
		{
			// Options and enum members behind constants, and a shared property that is no tag.
			code: `${VALIBOT} const Ok = v.strictObject({ ...base, v: v.literal(1), status: v.literal(Status.Ok) }); const Bad = v.looseObject({ v: v.literal(1), status: v.literal(Status.Bad) }); v.unionAsync([Ok, Bad]);`,
			errors: [
				{
					messageId: 'discriminate',
					data: { name: 'unionAsync', target: 'variantAsync', tag: 'status' },
					suggestions: [
						{
							messageId: 'rewrite',
							output: `${VALIBOT} const Ok = v.strictObject({ ...base, v: v.literal(1), status: v.literal(Status.Ok) }); const Bad = v.looseObject({ v: v.literal(1), status: v.literal(Status.Bad) }); v.variantAsync("status", [Ok, Bad]);`,
						},
					],
				},
			],
		},
		{
			code: 'import { union, object, literal } from "valibot"; union([object({ type: literal("a") }), object({ type: literal("b") })]);',
			errors: [{ messageId: 'discriminate' }],
		},
		{
			code: `${ZOD} z.union([z.object({ type: z.literal("a") }), z.object({ type: z.literal("b") })]);`,
			errors: [
				{
					messageId: 'discriminate',
					suggestions: [
						{
							messageId: 'rewrite',
							output: `${ZOD} z.discriminatedUnion("type", [z.object({ type: z.literal("a") }), z.object({ type: z.literal("b") })]);`,
						},
					],
				},
			],
		},
	],
});

UNTYPED_RULE_TESTER.run('prefer-discriminated-union', eslintRule(PREFER_DISCRIMINATED_UNION), {
	valid: [`${VALIBOT} v.union([v.string(), v.number()]);`],
	invalid: [
		{
			code: 'import * as z from "zod/v4"; z.union([z.object({ a: z.literal(1) }), z.object({ a: z.literal(2) })]);',
			errors: [{ messageId: 'discriminate', suggestions: 1 }],
		},
	],
});
