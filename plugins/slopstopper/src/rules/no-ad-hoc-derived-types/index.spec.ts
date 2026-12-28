import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_AD_HOC_DERIVED_TYPES } from './index.ts';

const cases = {
	valid: [
		'export type Pair = [typeof first, typeof second]; export const { first, second } = source;',
		'function build() { type Options = typeof options; const options = { id: 1 }; return options; }',
		'switch (kind) { case 1: type Value = typeof value; const value = 1; break; }',
		'export type Result = ReturnType<typeof load>;\n\n/** Load. */\nexport default function load() { return 1; }',
		'type Result = NonNullable<Awaited<ReturnType<typeof load>>>; export const load = async () => 1;',
		'type Parsed = ReturnType<typeof parse>; function parse(x: string): number; function parse(x: string) { return +x; }',
		'type Value = ReturnType<typeof read<string>>; declare function read<T>(): T;',
		'type Value = ReturnType<typeof api.read>; const api = { read() { return 1; } };',
		'type Value = ReturnType<typeof Api.read>; class Api { static read() {} }',
		'type Value = ReturnType<Read>; type Read = () => string;',
		'type Value = ReturnType<Read>; interface Read { (): string; }',
		'type Args = Parameters<typeof load>; export type Loaded = Awaited<ReturnType<typeof load>>; export async function load(id: string) { return id; }',
		'type Result<F extends () => string> = ReturnType<F>;',
		'type Result<F extends () => string> = ReturnType<(F)>;',
		'import { load } from "./data"; function render() { type Result = ReturnType<typeof load>; const load = () => 1; }',
		'type ReturnType<T> = T; let value: ReturnType<string>;',
		'import type { ReturnType } from "./types"; let value: ReturnType<string>;',
		'export type Element = (typeof VALUES)[number]; export const VALUES = ["a", "b"] as const;',
		'import { z } from "zod"; type Input = z.input<typeof Request>; export type Request = Readonly<z.infer<typeof Request>>; export const Request = z.object({ id: z.string() });',
		'type Props<T> = T extends keyof typeof Data ? { [K in keyof typeof Data]: [T, typeof Data[K]] } : never; const Data = { id: 1 };',
		'function f(x: unknown) { return typeof x === "number"; }',
		'type Left = typeof left; const left = 1; type Right = typeof right; const right = 2; type Combined = [Left, Right];',
		'type Input = z.input<typeof Configuration>; const Configuration = z.object({}); interface Options extends Input {}',
		'const base = [1]; type Item = (typeof values)[number]; const values = base;',
		'const source = { count: 1 }; const other = 0; function read() { type Key = keyof typeof source; const source = { label: "" }; }',
	],
	invalid: [
		invalid('type Read = () => string; type Result = ReturnType<Read>;', 'collocate'),
		invalid('type Result = ReturnType<() => typeof value>; const value = 1;', 'inline'),
		invalid('const options = { id: 1 }; function run(input: typeof options) {}', 'inline'),
		invalid('type Run = (input: typeof options) => void; const options = { id: 1 };', 'inline'),
		invalid(
			'function run() { type Options = typeof options; } const options = { id: 1 };',
			'collocate',
		),
		invalid(
			'import { Configuration } from "./settings"; export interface ClaudeOptions extends z.input<typeof Configuration> {}',
			'imported',
		),
		invalid(
			'import { Configuration } from "./settings"; let options: z.infer<typeof Configuration>;',
			'imported',
		),
		invalid('import { client } from "third-party"; consume<typeof client>();', 'imported'),
		invalid('const x = 1; const y: typeof x = 1;', 'inline'),
		invalid('const x = 1; type Generic<T extends typeof x> = T;', 'inline'),
		invalid('function load() {} function f<T extends ReturnType<typeof load>>() {}', 'inline'),
		invalid('type Box = { member: typeof x }; const x = 1;', 'inline'),
		invalid('const xs = [1]; value satisfies (typeof xs)[number];', 'inline'),
		invalid('function f(x: number) { type Value = typeof x; }', 'unnamed'),
		invalid(
			'const left = 1; const right = 2; type Combined = [typeof left, typeof right, typeof left];',
			'multiple',
		),
		invalid('type Mixed = [typeof local, typeof absent]; const local = 1;', 'global'),
		invalid('let value: Custom.ReturnType<typeof load>;', 'global'),

		{
			code: 'import { load } from "./data"; type Mixture = [typeof Promise, typeof load];',
			errors: [{ messageId: 'global' }, { messageId: 'imported' }],
		},
		invalid(
			'export const Response = z.object({ success: z.boolean() }); export type Response = z.infer<typeof Response>;',
			'collocate',
		),
		invalid('const labels = { a: 1 }; type Label = keyof typeof labels;', 'collocate'),

		invalid(
			'function load() { return 1; } function render(value: ReturnType<typeof load>) {}',
			'inline',
		),
		invalid(
			'const load = async () => 1; let value: Awaited<ReturnType<typeof load>>;',
			'inline',
		),
		invalid('function load() {} type Result = ReturnType<typeof load>;', 'collocate'),
		invalid('type Result = ReturnType<typeof load>; run(); const load = () => 1;', 'collocate'),
		invalid('type State = { data: ReturnType<typeof load> }; const load = () => 1;', 'inline'),
		invalid(
			'import { load as read } from "./data"; type Result = ReturnType<typeof read>;',
			'imported',
		),
		invalid(
			'import * as api from "./data"; type Result = Awaited<ReturnType<typeof api.read>>;',
			'imported',
		),
		invalid('type Result = ReturnType<typeof import("./data").read>;', 'imported'),
		invalid('type Timer = ReturnType<typeof setTimeout>;', 'global'),
		invalid('import type { Read } from "./data"; type Value = ReturnType<Read>;', 'imported'),
		invalid(
			'function render<F extends () => string>() { type Result = ReturnType<F>; }',
			'adHoc',
		),
		invalid(
			'const load = () => 1; function render() { type Result = ReturnType<typeof load>; }',
			'collocate',
		),
		invalid('function load() {} type Late = Parameters<typeof load>;', 'collocate'),
		invalid('function load() {} type Late = typeof load;', 'collocate'),
		invalid(
			'type Result = Awaited<typeof pending>; const separator = 1; const pending = Promise.resolve(1);',
			'collocate',
		),
		invalid(
			'import load from "@workspace/load"; type First = Parameters<typeof load>[0];',
			'imported',
		),
		invalid('type Member = typeof import("node:path").join;', 'imported'),
		invalid(
			'type Label = keyof typeof labels; const other = 3; const labels = { a: 1 };',
			'collocate',
		),
		invalid(
			'function load(id: string) { return id; } function render(input: Parameters<typeof load>[0]) {}',
			'inline',
		),
		invalid(
			'type Wrapper<K, T> = [K, T]; function load() {} type Late = Wrapper<string, typeof load>;',
			'collocate',
		),
		invalid(
			'type Result = z.infer<typeof Schema>; const separator = 1; export declare const Schema: { readonly value: string };',
			'collocate',
		),
		invalid(
			'declare function factory(x: string): string; function factory(x: unknown) { return String(x); } type Output = ReturnType<typeof factory>;',
			'collocate',
		),
		invalid(
			'type First = typeof source; type Unrelated = string; type Second = keyof typeof source; const source = { a: 1 };',
			'collocate',
		),
		invalid('import type * as ns from "#types"; type Members = typeof ns.member;', 'imported'),
		invalid('import fs = require("node:fs"); type Open = typeof fs.open;', 'imported'),
		{
			code: 'const local = 1; import { external } from "vendor";\ntype Combined = [typeof local,\n typeof external];',
			errors: [
				{ messageId: 'collocate', line: 2 },
				{ messageId: 'imported', line: 3 },
			],
		},
		invalid(
			'class Server { constructor(readonly name: string) {} } type Args = ConstructorParameters<typeof Server>;',
			'collocate',
		),
		invalid('class Server {} type Value = InstanceType<typeof Server>;', 'collocate'),
		invalid(
			'type ReturnType<T> = T; const load = () => 1; type Late = ReturnType<typeof load>;',
			'collocate',
		),
		invalid(
			'const source = { id: 1 }; const separator = 1; type Late = [typeof source, keyof typeof source];',
			'collocate',
		),
		invalid(
			'const api = { load() {} }; type Result = ReturnType<typeof api.load>;',
			'collocate',
		),
		invalid('type Value = typeof Promise;', 'global'),
		{
			code: 'function load() {}\n\nexport type Late = Parameters<typeof load>[0];',
			errors: [
				{
					messageId: 'collocate',
					line: 3,
					data: { alias: 'Late', name: 'load' },
				},
			],
		},
	],
};

OXLINT_RULE_TESTER.run('no-ad-hoc-derived-types', NO_AD_HOC_DERIVED_TYPES, cases);
UNTYPED_RULE_TESTER.run('no-ad-hoc-derived-types', eslintRule(NO_AD_HOC_DERIVED_TYPES), cases);

function invalid(code: string, messageId: string) {
	return { code, errors: [{ messageId }] };
}
