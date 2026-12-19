import { TYPED_RULE_TESTER, eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_PREMATURE_DECLARATION } from './index.ts';

const SUCCESSES = [
	'function collect(results: Result[]) {',
	'\tconst successes: Value[] = [];',
	'',
	'\tif (results.length === 0) return [];',
	'\tlogStart();',
	'\ttrackCollection();',
	'',
	'\tlet failureCount = 0;',
	'\tfor (const result of results) {',
	'\t\tif (result.ok) successes.push(result.value);',
	'\t\telse ++failureCount;',
	'\t}',
	'\treturn { successes, failureCount };',
	'}',
].join('\n');

const MOVED_SUCCESSES = SUCCESSES.replace('\tconst successes: Value[] = [];\n\n', '').replace(
	'\tlet failureCount',
	'\tconst successes: Value[] = [];\n\tlet failureCount',
);

const METRICS = [
	'export function write(passes: number, runs: number, files: File[]) {',
	'\tconst to = { passes, runs };',
	'\tprepareReport();',
	'\twriteHeader();',
	'\tconst rate = passes / runs;',
	'\tfor (const file of files) {',
	'\t\twriteResult(file, to, rate);',
	'\t}',
	'}',
].join('\n');

const MOVED_METRICS = METRICS.replace('\tconst to = { passes, runs };\n', '').replace(
	'\tconst rate',
	'\tconst to = { passes, runs };\n\tconst rate',
);

const CALL = [
	'function collect(name, paths, documents) {',
	'\tconst layout = layoutOf(name, paths);',
	'\tconst rootRuns = rootSkillRuns(layout, documents);',
	'\treadNotes();',
	'\twriteSummary(layout);',
	'\tif (complete()) return [];',
	'\treturn rootRuns;',
	'}',
].join('\n');

const ACCUMULATOR = {
	code: SUCCESSES,
	output: null,
	errors: [on('successes', 10, MOVED_SUCCESSES)],
};

OXLINT_RULE_TESTER.run('no-premature-declaration', NO_PREMATURE_DECLARATION, {
	valid: [
		'function f(state) {\n const existed = "x" in state;\n state.x=1;\n log();\n return existed;\n}',
		'function f(state) {\n const label = "" + state;\n state.name="new";\n log();\n return label;\n}',
		'function f() {\n let make = one;\n const v = make();\n make = two;\n log();\n next();\n exit();\n return v;\n}',
		'function f() {\n const x = [];\n a();\n b();\n if (enabled) send(x);\n}',
		MOVED_SUCCESSES,
		MOVED_METRICS,
		'function f() {\nconst a = [];\nconst b = [];\nconst c = [];\n\nif (empty) return {a,b,c};\n}',
		// Keep compact code and small local gaps intact.
		'function f() { const value = []; log(); flush(); return value; }',
		'function f() {\n\tconst value = [];\n\tlog();\n\treturn value;\n}',
		'function f(index) {\n\tconst above = index;\n\tconst below = index + 1;\n\tif (below >= size) return [];\n\tlog();\n\treturn { above, below };\n}',
		// A Snapshot can change when the source is mutated later.
		'function f(state) {\n\tconst value = state.value;\n\tlog();\n\tstate.value = next;\n\treturn value;\n}',
		// A Capture can be read when unrelated code invokes a closure.
		'function f() {\n\tconst value = [];\n\tlog();\n\tflush();\n\treturn () => value;\n}',
		// A known asynchronous call starts work immediately.
		'async function start() {\n\tlog();\n}\nfunction f() {\n\tconst value = start();\n\tlog();\n\tflush();\n\trecord();\n\tclose();\n\treturn value;\n}',
		// Resource declarations control disposal order and lifetime.
		'function f() {\n\tusing value = open();\n\tlog();\n\tflush();\n\trecord();\n\tclose();\n\treturn value.name;\n}',
		// A different switch clause can consume the same binding.
		'function f(x) {\n\tswitch (x) {\n\t\tcase 1:\n\t\t\tconst value = [];\n\t\t\tlog();\n\t\t\tflush();\n\t\t\tkeep(value);\n\t\tcase 2:\n\t\t\treturn value;\n\t}\n}',
	],
	invalid: [
		ACCUMULATOR,
		{
			code: 'function f(){\n const value = [];\n log();\n flush(); // note\n return value;\n}',
			output: null,
			errors: [on('value', 5, null)],
		},
		{
			code: 'function f(){\n log(); /* note */\n const value = [];\n log();\n flush();\n return value;\n}',
			output: null,
			errors: [on('value', 6, null)],
		},
		{ code: METRICS, output: null, errors: [on('to', 7, MOVED_METRICS)] },
		{
			code: 'function f() {\n const saved = [Later];\n log();\n class Later {}\n return saved;\n}',
			output: null,
			errors: [on('saved', 5, null)],
		},
		{
			code: 'function f() {\n const saved = [];\n eval("saved.push(1)");\n log();\n return saved;\n}',
			output: null,
			errors: [on('saved', 5, null)],
		},
		{
			code: 'function f(x: string | number) {\n const saved = [x];\n if (typeof x === "string") return [];\n saved.push("fallback");\n return saved;\n}',
			output: null,
			errors: [on('saved', 4, null)],
		},
		{
			code: CALL,
			output: null,
			errors: [
				{
					messageId: 'premature-call',
					data: { name: 'rootRuns', line: 7 },
					suggestions: [],
				},
			],
		},
		{
			// Deleting the declaration could join log() and the following bracket expression.
			code: 'function f() {\n\tlog()\n\tconst value = [];\n\t[0].forEach(log);\n\tflush();\n\treturn value;\n}',
			output: null,
			errors: [on('value', 6, null)],
		},
		{
			code: 'function f() {\n\tconst value = [];\n\tlog();\n\tflush();\n\t// Keep this with the return statement.\n\treturn value;\n}',
			output: null,
			errors: [on('value', 6, null)],
		},
	],
});

UNTYPED_RULE_TESTER.run('no-premature-declaration', eslintRule(NO_PREMATURE_DECLARATION), {
	valid: [
		MOVED_SUCCESSES,
		'function test(){\n const saved = {before};\n log();\n var before = 1;\n return saved;\n}',
		'function load(x:string):Promise<string>; async function load(x:string){return x;} function test(){\n const result=load("x");\n a();\n b();\n c();\n d();\n return result;\n}',
	],
	invalid: [
		ACCUMULATOR,
		{
			languageOptions: { sourceType: 'script' },
			code: 'function f(x) {\n const saved = [x];\n arguments[0] = 2;\n log();\n return saved;\n}',
			output: null,
			errors: [on('saved', 5, null)],
		},
		{
			code: [
				'function parseConfig(input) { return JSON.parse(input); }',
				'function run(input, dryRun) {',
				'\tconst config = parseConfig(input);',
				'\tinitializeDatabase();',
				'\tregisterHandlers();',
				'\tif (dryRun) return;',
				'\tstart(config);',
				'}',
			].join('\n'),
			output: null,
			errors: [
				{ messageId: 'premature-call', data: { name: 'config', line: 7 }, suggestions: [] },
			],
		},
		{
			code: 'function f(){\n const value = [];\n log();\n flush(); // @ts-ignore\n return missing(value);\n}',
			output: null,
			errors: [on('value', 5, null)],
		},
		{
			code: 'function f(){\n log(); // @ts-expect-error\n const value = [];\n log();\n flush();\n return value;\n}',
			output: null,
			errors: [on('value', 6, null)],
		},
	],
});

function on(name: string, line: number, output: string | null) {
	const data = { name, line };
	return {
		messageId: 'premature',
		data,
		suggestions: output === null ? [] : [{ messageId: 'move', data, output }],
	};
}

TYPED_RULE_TESTER.run('no-premature-declaration', eslintRule(NO_PREMATURE_DECLARATION), {
	valid: [
		'declare function loadAsync(): Promise<string> | undefined; function collect() {\n const value = loadAsync();\n log();\n flush();\n record();\n close();\n return value;\n}',
	],
	invalid: [],
});
