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

test('CORE rejects embedded assignments once and preserves standalone loop updates', () => {
	const linter = new Linter({ configType: 'flat' });
	const code = `let x, y;
x ??= [];
({ x } = obj);
for (x = 0, y = 2; x < y; x = y, y += 1) use(x);
if ((x = read())) use(x);
function f() { return x = 1; }
y = x = 2;
(x ??= []).push(y);
const a = (x += 2);
class C { field = x = 1; }
for (; x = read(); x = (y += 1)) use(x);
const fn = (v = 1) => (x = v);`;
	const reports = linter.verify(code, [{ plugins: PLUGINS, rules: SYNTAX_RULES }]);
	const embedded = reports.filter(({ ruleId }) => {
		if (ruleId === null) return false;
		switch (ruleId) {
			case 'no-restricted-syntax':
			case 'no-cond-assign':
			case 'no-multi-assign':
			case 'no-return-assign':
				return true;
			default:
				return false;
		}
	});
	expect(embedded.map(({ line }) => line)).toEqual([5, 6, 7, 8, 9, 10, 11, 11, 12]);
});

test('CORE reports grouped operands once and permits ordinary call arguments', () => {
	const linter = new Linter({ configType: 'flat' });
	const code = `const call = async thing => (await thing).method();
const readOr = async thing => (await thing) ?? 0;
const choose = async thing => (await thing) ? 1 : 0;
async function run(thing) { const value = await thing; return value.method(); }
function* read() { return (yield thing).method(); }
async function pass(thing) { return consume(await thing); }
const exceeds = (n ?? fallback) > limit;
const named = n ?? fallback;
const ok = named > limit;
const fallbackValue = (n || 1) + 2;
const results = (items ?? []).map(render);`;
	const reports = linter.verify(code, [{ plugins: PLUGINS, rules: SYNTAX_RULES }]);
	const grouped = 'slopstopper/no-grouped-operands';
	expect(
		reports
			.filter(({ ruleId }) => {
				if (ruleId === null) return false;
				switch (ruleId) {
					case 'unicorn/no-await-expression-member':
					case 'slopstopper/no-non-boolean-logical':
					case 'slopstopper/no-empty-iteration-fallback':
					case grouped:
					case 'no-restricted-syntax':
						return true;
					default:
						return false;
				}
			})
			.map(({ line, ruleId }) => [line, ruleId]),
	).toEqual([
		[1, grouped],
		[2, grouped],
		[3, grouped],
		[5, grouped],
		[7, grouped],
		[10, 'slopstopper/no-non-boolean-logical'],
		[11, 'slopstopper/no-empty-iteration-fallback'],
	]);
});

test('Iteration guards take precedence over generic logical and grouping advice', () => {
	const linter = new Linter({ configType: 'flat' });
	const code = `const selected = primary ?? (ready ? backup : []);
for (const item of selected) use(item);
const rows = input || [];
for (const row of rows) use(row);
(items || []).map(use);
xs.flatMap(({items}) => items || []);
(ready ? items : []).filter(test);
for (const item of (await load())?.items ?? []) use(item);`;
	const reports = linter.verify(code, [{ plugins: PLUGINS, rules: SYNTAX_RULES }], 'probe.js');
	expect(
		reports
			.filter(({ ruleId }) => ruleId?.startsWith('slopstopper/') === true)
			.map(({ messageId }) => messageId),
	).toEqual([
		'iterationFallback',
		'iterationFallback',
		'iterationFallback',
		'flatMapFallback',
		'iterationFallback',
		'iterationFallback',
		'grouped',
	]);
});

test('CORE reports each inconsistent re-export once', () => {
	const linter = new Linter({ configType: 'flat' });
	const config = [{ plugins: PLUGINS, rules: SYNTAX_RULES }];
	const code = `import { A, B, E } from './x.js';

export { B, E };
export { A, C } from './x.js';
export { D } from './x.js';
use(A, E);`;
	const reports = linter.verify(code, config, 'probe.js');
	expect(reports.map(({ line, messageId }) => [line, messageId])).toEqual([
		[3, 'passedAlong'],
		[4, 'repeatedSource'],
	]);

	const { output, messages } = linter.verifyAndFix(code, config, 'probe.js');
	expect(messages).toEqual([]);
	expect(output).toContain("export { B } from './x.js';");
});

test('CORE separates duplicate union branches from repeated expressions in distinct branches', () => {
	const linter = new Linter({ cwd: import.meta.dirname });
	const config = [{ files: ['**/*.ts'] }, ...compose(CORE)];
	const reports = linter.verify(
		`export type Same<A> = Readonly<keyof A> | Readonly<keyof A>;
export type Different<A> = Promise<keyof A> | Array<keyof A>;
export type Nested<A> = Promise<Array<keyof A> | undefined> | Promise<Array<keyof A> | undefined>;
export type Flat<A> = Promise<keyof A> | (Promise<keyof A> | null);
export type Mixed<A> = Promise<keyof A> | Promise<keyof A> | Array<keyof A>;
export type Both<A> = Readonly<keyof A> & Readonly<keyof A>;`,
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
		[2, 'slopstopper/no-repeated-type-expressions'],
		[3, '@typescript-eslint/no-duplicate-type-constituents'],
		[4, '@typescript-eslint/no-duplicate-type-constituents'],
		[5, '@typescript-eslint/no-duplicate-type-constituents'],
		[5, 'slopstopper/no-repeated-type-expressions'],
		[6, '@typescript-eslint/no-duplicate-type-constituents'],
	]);
}, 15_000);

test('CORE reports generic return erasure once', () => {
	const linter = new Linter({ cwd: import.meta.dirname });
	const config = [{ files: ['**/*.ts'] }, ...compose(CORE)];
	const reports = linter.verify(
		'interface Result<T> { data: T } export function forward<T>(result: Result<T>): Result<unknown> { return result; }',
		config,
		import.meta.filename,
	);
	expect(reports.map(({ ruleId }) => ruleId)).toEqual(['slopstopper/no-known-value-widening']);
}, 15_000);

test('CORE fixes same-name awaited declarations once', () => {
	const linter = new Linter({ cwd: import.meta.dirname });
	const config = [{ files: ['**/*.ts'] }, ...compose(CORE)];
	const code =
		'export async function read(data: Promise<{ name: string }>) { const name = (await data).name; return name.toUpperCase(); }';
	const reports = linter.verify(code, config, import.meta.filename);
	expect(reports.map(({ ruleId }) => ruleId)).toEqual([
		'@typescript-eslint/prefer-destructuring',
	]);
	const { output } = linter.verifyAndFix(code, config, import.meta.filename);
	expect(output).toContain('= await data;');
}, 15_000);

test(
	'typed CORE gives specific lookup advice without a competing temporary or indexing report',
	{ timeout: 15_000 },
	() => {
		const linter = new Linter({ cwd: import.meta.dirname });
		const config = [{ files: ['**/*.ts'] }, ...compose(CORE)];
		const reports = linter.verify(
			`export function first(xs: number[]) { return xs.filter(x => x > 0)[0]; }
export function at(xs: number[]) { return xs.filter(x => x > 0).at(0); }
export function positive(xs: number[]) { return xs.filter(x => x > 0).length > 0; }
export function found(xs: number[]) { return xs.find(x => x > 0); }
export function anyPositive(xs: number[]) { return xs.some(x => x > 0); }
export function key(xs: number[]) { return xs.filter(x => x > 0)['0']; }`,
			config,
			import.meta.filename,
		);
		expect(reports.map(({ line, ruleId }) => [line, ruleId])).toEqual([
			[1, '@typescript-eslint/prefer-find'],
			[2, '@typescript-eslint/prefer-find'],
			[3, 'unicorn/prefer-array-some'],
			[6, '@typescript-eslint/prefer-find'],
		]);
	},
);

test(
	'CORE enforces all four policies without rewriting an iterator collection into a lazy result',
	{ timeout: 15_000 },
	() => {
		const linter = new Linter({ cwd: import.meta.dirname });
		const config = [{ files: ['**/*.ts'] }, ...compose(CORE)];
		const code = `export function count(n?: number) { return (n ?? 0) > 0; }
export function head(pair: readonly [string, number]) { return pair[0]; }
export async function batch(first: Promise<string>, tasks: Promise<number>[]) { const [a, b] = await Promise.all([first, Promise.all(tasks)]); return { a, b }; }
export function collect(items: number[]) { return Array.from(items.values()); }
export function positives(items: number[]) { return [...items.values().filter(n => n > 0)]; }`;
		const { output, messages } = linter.verifyAndFix(code, config, import.meta.filename);
		expect(output).toBe(code);
		expect(messages.map(({ line, ruleId }) => [line, ruleId])).toEqual([
			[1, 'slopstopper/no-grouped-operands'],
			[2, 'slopstopper/no-array-indexing'],
			[3, 'slopstopper/prefer-flat-promise-all'],
			[4, 'slopstopper/prefer-iterator-collection'],
			[5, 'slopstopper/prefer-iterator-collection'],
		]);
	},
);

test('ESLint accepts every generated rule that runs without type information', () => {
	const linter = new Linter({ configType: 'flat' });
	expect(() =>
		linter.verify('', [{ plugins: PLUGINS, rules: SYNTAX_RULES }], 'probe.js'),
	).not.toThrow();
});

test(
	'CORE reports each array direction once, checks tuple bindings and keeps object destructuring',
	{ timeout: 15_000 },
	() => {
		const linter = new Linter({ cwd: import.meta.dirname });
		const config = [{ files: ['**/*.ts'] }, ...compose(CORE)];
		const code = `export function requirePair([a, b, ...rest]: readonly string[]) {
		if (typeof a === 'undefined' || typeof b === 'undefined' || rest.length > 0) throw new Error('Expected two values');
		return [a, b];
	}
	export function takeFirst([a, , ...rest]: readonly string[]) {
		if (typeof a === 'undefined' || rest.length > 0) throw new Error('Expected one or two values');
		return a;
	}
	export function search(vertices: string[], middle: number) { return vertices[middle]; }
	export function read(items: string[], pair: [number, number], person: { name: string }) {
		const first = items[0];
		const last = items[items.length - 1];
		const left = pair[0];
		const other = items.at(1);
		const name = person.name;
		return { first, last, left, name, other, person };
	}`;
		const reports = linter.verify(code, config, import.meta.filename);
		expect(reports.map(({ ruleId }) => ruleId)).toEqual([
			'@typescript-eslint/prefer-destructuring',
			'unicorn/prefer-at',
			'@typescript-eslint/prefer-destructuring',
			'slopstopper/no-array-indexing',
			'@typescript-eslint/prefer-destructuring',
		]);
	},
);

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

test('CORE distinguishes a renamed value from a snapshot', () => {
	const linter = new Linter({ configType: 'flat' });
	const code = `function f(value) {
const snapshot = value;
value = next();
const result = snapshot;
return result;
}`;
	const messages = linter.verify(code, [{ plugins: PLUGINS, rules: SYNTAX_RULES }]);
	expect(
		messages
			.filter(({ ruleId }) => ruleId === 'slopstopper/no-useless-alias')
			.map(({ line }) => line),
	).toEqual([4]);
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

test('one switch decision owns its comparisons, membership tests, and early returns', () => {
	const linter = new Linter({ configType: 'flat' });
	const config = [{ plugins: PLUGINS, rules: SYNTAX_RULES }];
	const code = `export function classify(value) {
	const special = new Set([1, 2]);
	if (special.has(value)) return 'special';
	if ((value === 3 || value === 4) && ready()) return 'ready';
	return 'other';
}`;
	const { messages, output } = linter.verifyAndFix(code, config, 'probe.js');
	expect(output).toContain('special.has(value)');
	expect(messages.map(({ messageId }) => messageId)).toEqual(['switch-membership']);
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

test('automatic fixes keep repeated property reads in both kinds of decisions', () => {
	const linter = new Linter({ configType: 'flat' });
	const config = [{ plugins: PLUGINS, rules: SYNTAX_RULES }];
	const code = `export function classify(input) {
	observe(input);
	if (input.kind === 1) return 'one';
	if (input.kind === 2) return 'two';
	return 'other';
}
export function check(input) {
	observe(input);
	if (input.ready) return 1;
	if (!input.ready) return 2;
}`;
	const { messages, output } = linter.verifyAndFix(code, config, 'probe.js');
	expect(output.split('input.kind')).toHaveLength(3);
	expect(output.split('input.ready')).toHaveLength(3);
	expect(messages.map(({ messageId }) => messageId)).toEqual([
		'preferSwitchMayChange',
		'exclusiveBranchesMayChange',
	]);
});

test('typescript-eslint defines every generated type-aware rule', () => {
	const rules = PLUGINS['@typescript-eslint']?.rules ?? {};
	const missing: string[] = [];
	for (const name of TYPE_AWARE_RULE_NAMES) {
		if (!Object.hasOwn(rules, name.slice(TYPESCRIPT_PREFIX.length))) missing.push(name);
	}
	expect(missing).toEqual([]);
});
