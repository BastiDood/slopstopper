import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_AD_HOC_RETURN_TYPE } from './index.ts';

const cases = {
	valid: [
		'export type Result = ReturnType<typeof load>;\n\n/** Load. */\nexport default function load() { return 1; }',
		'type Result = NonNullable<Awaited<ReturnType<typeof load>>>; export const load = async () => 1;',
		'type Parsed = ReturnType<typeof parse>; function parse(x: string): number; function parse(x: string) { return +x; }',
		'type Value = ReturnType<typeof read<string>>; declare function read<T>(): T;',
		'type Value = ReturnType<typeof api.read>; const api = { read() { return 1; } };',
		'type Value = ReturnType<typeof Api.read>; class Api { static read() {} }',
		'type Value = ReturnType<Read>; type Read = () => string;',
		'type Result<F extends () => string> = ReturnType<F>;',
		'import { load } from "./data"; function render() { type Result = ReturnType<typeof load>; const load = () => 1; }',
		'type ReturnType<T> = T; let value: ReturnType<string>;',
		'import type { ReturnType } from "./types"; let value: ReturnType<string>;',
		'let value: Custom.ReturnType<typeof load>;',
	],
	invalid: [
		invalid('function load() { return 1; } function render(value: ReturnType<typeof load>) {}'),
		invalid('const load = async () => 1; let value: Awaited<ReturnType<typeof load>>;'),
		invalid('function load() {} type Result = ReturnType<typeof load>;'),
		invalid('type Result = ReturnType<typeof load>; run(); const load = () => 1;'),
		invalid('type State = { data: ReturnType<typeof load> }; const load = () => 1;'),
		invalid('import { load as read } from "./data"; type Result = ReturnType<typeof read>;'),
		invalid(
			'import * as api from "./data"; type Result = Awaited<ReturnType<typeof api.read>>;',
		),
		invalid('type Result = ReturnType<typeof import("./data").read>;'),
		invalid('type Timer = ReturnType<typeof setTimeout>;'),
		invalid('import type { Read } from "./data"; type Value = ReturnType<Read>;'),
		invalid('function render<F extends () => string>() { type Result = ReturnType<F>; }'),
		invalid(
			'const load = () => 1; function render() { type Result = ReturnType<typeof load>; }',
		),
	],
};

OXLINT_RULE_TESTER.run('no-ad-hoc-return-type', NO_AD_HOC_RETURN_TYPE, cases);
UNTYPED_RULE_TESTER.run('no-ad-hoc-return-type', eslintRule(NO_AD_HOC_RETURN_TYPE), cases);

function invalid(code: string) {
	return { code, errors: [{ messageId: 'adHoc' }] };
}
