import { type ESLint, Linter } from 'eslint';
import { expect, test } from 'vitest';

import { compose } from './compose/index.ts';
import { CORE } from './core.ts';
import { NODE } from './node.ts';
import { TANSTACK_QUERY } from './tanstack/query.ts';
import { TANSTACK_TABLE } from './tanstack/table.ts';
import { VITEST } from './vitest.ts';

const TYPESCRIPT_PREFIX = '@typescript-eslint/';
const PLUGINS: Record<string, ESLint.Plugin> = {};
const SYNTAX_RULES: Linter.RulesRecord = {};
const TYPE_AWARE_RULE_NAMES: string[] = [];

for (const { plugins, rules } of compose(CORE, NODE, VITEST, TANSTACK_QUERY, TANSTACK_TABLE)) {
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

test('ESLint accepts every generated rule that runs without type information', () => {
	const linter = new Linter({ configType: 'flat' });
	expect(() =>
		linter.verify('', [{ plugins: PLUGINS, rules: SYNTAX_RULES }], 'probe.js'),
	).not.toThrow();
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

test('typescript-eslint defines every generated type-aware rule', () => {
	const rules = PLUGINS['@typescript-eslint']?.rules ?? {};
	const missing: string[] = [];
	for (const name of TYPE_AWARE_RULE_NAMES) {
		if (!Object.hasOwn(rules, name.slice(TYPESCRIPT_PREFIX.length))) missing.push(name);
	}
	expect(missing).toEqual([]);
});
