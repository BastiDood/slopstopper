import { type ESLint, Linter } from 'eslint';
import { expect, test } from 'vitest';

import { compose } from './compose/index.ts';
import { CORE } from './core.ts';
import { NODE } from './node.ts';
import { TANSTACK_QUERY } from './tanstack/query.ts';
import { TANSTACK_TABLE } from './tanstack/table.ts';
import { VALIBOT } from './valibot.ts';
import { VITEST } from './vitest.ts';
import { ZOD } from './zod.ts';

const TYPESCRIPT_PREFIX = '@typescript-eslint/';
const PLUGINS: Record<string, ESLint.Plugin> = {};
const SYNTAX_RULES: Linter.RulesRecord = {};
const TYPE_AWARE_RULE_NAMES: string[] = [];

for (const { plugins, rules } of compose(
	CORE,
	NODE,
	VITEST,
	TANSTACK_QUERY,
	TANSTACK_TABLE,
	VALIBOT,
	ZOD,
)) {
	Object.assign(PLUGINS, plugins);
	if (typeof rules === 'undefined') continue;
	for (const name in rules) {
		if (!Object.hasOwn(rules, name)) continue;

		const rule = rules[name];
		if (typeof rule === 'undefined') continue;
		if (name.startsWith(TYPESCRIPT_PREFIX)) TYPE_AWARE_RULE_NAMES.push(name);
		else SYNTAX_RULES[name] = rule;
	}
}

test('a consumer can extend the syntax policy across matching scopes', () => {
	const linter = new Linter({ configType: 'flat' });
	const config = compose(CORE, {
		restrictions: { syntax: [{ selector: 'DebuggerStatement', message: 'global' }] },
		scopedRestrictions: [
			{
				files: ['**/*.js'],
				restrictions: { syntax: [{ selector: 'ThisExpression', message: 'broad' }] },
			},
			{
				files: ['**/*.test.js'],
				restrictions: { syntax: [{ selector: 'EmptyStatement', message: 'narrow' }] },
			},
		],
	});
	const scopes = config.filter(({ name }) => name?.endsWith('restrictions') === true);
	const reports = linter.verify('debugger; this.x(); ; void 0;', scopes, 'probe.test.js');
	expect(reports.map(({ message }) => message)).toEqual([
		'global',
		'broad',
		'narrow',
		expect.stringContaining('void 0'),
	]);
});

test('iteration advice takes precedence over grouping and logical diagnostics', () => {
	const linter = new Linter({ configType: 'flat' });
	const reports = linter.verify(
		'(items || []).map(use);',
		[{ plugins: PLUGINS, rules: SYNTAX_RULES }],
		'probe.js',
	);
	expect(
		reports
			.filter(({ ruleId }) => ruleId?.startsWith('slopstopper/') === true)
			.map(({ messageId }) => messageId),
	).toEqual(['iterationFallback']);
});

test('CORE separates duplicate union branches from repeated expressions in distinct branches', () => {
	const linter = new Linter({ cwd: import.meta.dirname });
	const config = [{ files: ['**/*.ts'] }, ...compose(CORE)];
	const reports = linter.verify(
		'export type Mixed<A> = Promise<keyof A> | Promise<keyof A> | Array<keyof A>;',
		config,
		import.meta.filename,
	);
	expect(
		reports
			.filter(
				({ ruleId }) =>
					ruleId?.endsWith('no-duplicate-type-constituents') === true ||
					ruleId === 'slopstopper/no-repeated-type-expressions',
			)
			.map(({ line, ruleId }) => [line, ruleId]),
	).toEqual([
		[1, '@typescript-eslint/no-duplicate-type-constituents'],
		[1, 'slopstopper/no-repeated-type-expressions'],
	]);
}, 15_000);

test('ESLint accepts every generated rule that runs without type information', () => {
	const linter = new Linter({ configType: 'flat' });
	expect(() =>
		linter.verify('', [{ plugins: PLUGINS, rules: SYNTAX_RULES }], 'probe.js'),
	).not.toThrow();
});

test('CORE stabilizes backward reads while reporting incomplete patterns', () => {
	const linter = new Linter({ cwd: import.meta.dirname });
	const config = [{ files: ['**/*.ts'] }, ...compose(CORE)];
	const code = `export function ends(items: number[]) {
const [first] = items;
return [first, items[items.length - 1]];
}`;
	const { output } = linter.verifyAndFix(code, config, import.meta.filename);
	expect(output).toContain('items.at(-1)');
	const {
		fixed,
		output: repeated,
		messages,
	} = linter.verifyAndFix(output, config, import.meta.filename);
	expect(fixed).toBe(false);
	expect(repeated).toBe(output);
	expect(messages.map(({ ruleId }) => ruleId)).toEqual(['slopstopper/require-array-rest']);
});

test('fixing sibling branches preserves both loop diagnostics', () => {
	const linter = new Linter({ configType: 'flat' });
	const config = [{ plugins: PLUGINS, rules: SYNTAX_RULES }];
	const code = `for (const comparison of enforcement.comparisons ?? []) {
		const { grader, decision } = comparison;
		if (decision === 'failed') failed.push({ grader, comparison });
		if (decision === 'unresolved') unresolved.push({ grader, comparison });
	}`;
	const loopRules = [
		'slopstopper/destructure-on-sight',
		'slopstopper/no-empty-iteration-fallback',
	];
	const diagnostics = linter.verify(code, config, 'probe.js');
	expect(diagnostics.map(({ ruleId }) => ruleId)).toEqual([
		...loopRules,
		'slopstopper/prefer-switch',
	]);

	const { output, messages } = linter.verifyAndFix(code, config, 'probe.js');
	expect(output).toContain('switch (decision)');
	expect(messages.map(({ ruleId }) => ruleId)).toEqual(loopRules);
});

test('Paragraph fixes preserve declaration order until the move suggestion is applied', () => {
	const linter = new Linter({ configType: 'flat' });
	const config = [{ plugins: PLUGINS, rules: SYNTAX_RULES }];
	const code = `export function collect() {
	const result = [0];
	const ready = isReady();

	if (!ready) return [];
	const rows = load();
	for (const row of rows) result.push(row);
	return result;
}`;
	const { output, messages } = linter.verifyAndFix(code, config, 'probe.js');
	expect(output).toBe(`export function collect() {
	const result = [0];
	const ready = isReady();
	if (!ready) return [];

	const rows = load();
	for (const row of rows) result.push(row);
	return result;
}`);
	expect(messages.map(({ ruleId }) => ruleId)).toEqual(['slopstopper/no-premature-declaration']);
	const [message, ...others] = messages;
	expect(others).toHaveLength(0);
	expect.assert(typeof message !== 'undefined');
	expect.assert(typeof message.suggestions !== 'undefined');
	const [suggestion, ...alternatives] = message.suggestions;
	expect(alternatives).toHaveLength(0);
	const move = suggestion?.fix;
	expect.assert(typeof move !== 'undefined');
	const {
		range: [start, end],
		text,
	} = move;
	const moved = output.slice(0, start) + text + output.slice(end);
	expect(moved).toContain('return [];\n\n\tconst result = [0];\n\tconst rows = load();');
	expect(linter.verify(moved, config, 'probe.js')).toEqual([]);
});

test('either decision rule can collect branches when ESLint retries interrupted setup', () => {
	const linter = new Linter({ configType: 'flat' });
	const code = `function classify(x) {
		if (x === 1) one();
		else if (x === 2) two();
		if (x) yes();
		if (!x) no();
	}`;
	const cases = 'slopstopper/prefer-switch';
	const stop = {
		rules: {
			setup: {
				create() {
					throw new Error('interrupted setup');
				},
			},
		},
	} satisfies ESLint.Plugin;
	expect(() =>
		linter.verify(
			code,
			[
				{
					plugins: { ...PLUGINS, stop },
					rules: { [cases]: 'error', 'stop/setup': 'error' },
				},
			],
			'probe.js',
		),
	).toThrow('interrupted setup');

	const branches = 'slopstopper/merge-exclusive-branches';
	const expected = ['preferSwitch', 'exclusiveBranches'];
	const first = linter.verify(
		linter.getSourceCode(),
		[{ plugins: PLUGINS, rules: { [branches]: 'error', [cases]: 'error' } }],
		'probe.js',
	);
	expect(first.map(({ messageId }) => messageId)).toEqual(expected);

	const second = linter.verify(
		linter.getSourceCode(),
		[{ plugins: PLUGINS, rules: { [cases]: 'error', [branches]: 'error' } }],
		'probe.js',
	);
	expect(second.map(({ messageId }) => messageId)).toEqual(expected);
});

test('typescript-eslint defines every generated type-aware rule', () => {
	const rules = PLUGINS['@typescript-eslint']?.rules ?? {};
	const missing: string[] = [];
	for (const name of TYPE_AWARE_RULE_NAMES) {
		if (!Object.hasOwn(rules, name.slice(TYPESCRIPT_PREFIX.length))) missing.push(name);
	}
	expect(missing).toEqual([]);
});
