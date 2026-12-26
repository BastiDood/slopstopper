import { RuleTester } from 'eslint';

import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { CONSISTENT_RE_EXPORTS } from './index.ts';

const VALID = [
	// The file uses the name, so one import and one plain export cover it.
	"import { A } from './x.ts'; export { A }; use(A);",
	// The file does not use the name.
	"export { A } from './x.ts';",
	// The two statements cover different names.
	"import { A } from './x.ts'; export { B } from './x.ts'; use(A);",
	// The names match, but the modules do not.
	"import { A } from './x.ts'; export { A as B } from './y.ts'; use(A);",
	"import A from './x.json' with { type: 'json' }; export { default } from './x.json'; use(A);",
	// The local name `B` is another export of the source than the re-exported `B`.
	"import { A as B } from './x.ts'; export { B } from './x.ts'; use(B);",
	// A use in a type position is a use.
	"import { A } from './x.ts'; export { A }; export type B = A[];",
	"import type { A } from './x.ts'; export type { A }; export const a: A = make();",
	"import { A } from './x.ts'; export { A }; export type B = typeof A;",
	// A declaration that does more than rename the import is a use.
	"import { A } from './x.ts'; export const B: Wide = A;",
	"import { A } from './x.ts'; export const B = A; use(B);",
	"import { A } from './x.ts'; export const B = A; export { B as C };",
	"import { A } from './x.ts'; export const B = A; use(A);",
	"import { A } from './x.ts'; export let B = A;",
	"import { A } from './x.ts'; const B = A; export { B };",
	"import type { A } from './x.ts'; export type B = A;",
	"import { A } from './x.ts'; export const B = A, C = 1;",
	"import { A } from './x.ts'; export const B = A; export interface B { id: string }",
	"import { A } from './x.ts'; namespace N { export const B = A; }",
	// An ambient module has its own exports.
	"import { A } from './x.ts'; declare module '*.svg' { export default A; }",
	// `export *` names nothing.
	"import { A } from './x.ts'; export * from './x.ts'; use(A);",
	// `oxc/no-barrel-file` reports namespace re-exports.
	"import * as A from './x.ts'; export { A };",
	"import * as A from './x.ts'; export * as A from './x.ts'; use(A);",
	// Unused imports belong to the compiler.
	"import { A } from './x.ts'; export { A } from './x.ts';",
	"import './x.ts'; export { A } from './x.ts';",
	// The exported name merges the import with a local type.
	"import { A } from './x.ts'; interface A { b: string } export { A };",
	// An export inside a namespace does not re-export from the module.
	"import { A } from './x.ts'; namespace N { export { A }; }",
	// A shadowing binding is not the import.
	"import { A } from './x.ts'; export { A }; use(A); function f(A: number) { return A; }",
];

OXLINT_RULE_TESTER.run('consistent-re-exports', CONSISTENT_RE_EXPORTS, {
	valid: [
		...VALID,
		// No export has the form of a source phase import.
		"import source A from './x.wasm'; export { A };",
		// The template or another script can use the name, which Oxlint does not show.
		...['a.svelte', 'a.astro', 'a.vue'].map(filename => ({
			filename,
			code: "import { A } from './x.ts'; export { A };",
		})),
	],
	invalid: [
		// Only passed along.
		{
			code: "import { A } from './x.ts';\nexport { A };\n",
			output: "export { A } from './x.ts';\n",
			errors: [passed('A', "export { A } from './x.ts';")],
		},
		// The double form.
		{
			code: "import { A } from './x.ts';\nexport { A } from './x.ts';\nuse(A);",
			output: "import { A } from './x.ts';\nexport { A };\nuse(A);",
			errors: [repeated('A', 'export { A };')],
		},
		// Each name counts on its own, even when another name of the same import is used.
		{
			code: "import { A, B } from './x.ts';\nexport { A, B };\nuse(A);",
			output: "import { A } from './x.ts';\nexport { A };\nexport { B } from './x.ts';\nuse(A);",
			errors: [passed('B', "export { B } from './x.ts';")],
		},
		{
			code: "import { A } from './x.ts';\nexport { A, B } from './x.ts';\nuse(A);",
			output: "import { A } from './x.ts';\nexport { B } from './x.ts';\nexport { A };\nuse(A);",
			errors: [repeated('A', 'export { A };')],
		},
		// Names from one import move together, next to unrelated exports.
		{
			code: "import { A, B } from './x.ts';\nconst c = 1;\nexport { A, c, B };",
			output: "const c = 1;\nexport { c };\nexport { A, B } from './x.ts';",
			errors: [
				passed('A', "export { A } from './x.ts';"),
				passed('B', "export { B } from './x.ts';"),
			],
		},
		// Renamed, default, and string names keep their public names.
		{
			code: "import { A as B } from './x.ts';\nexport { B as C, B as A };",
			output: "export { A as C, A } from './x.ts';",
			errors: [passed('B', "export { A as C } from './x.ts';")],
		},
		{
			code: "import D, { A, 'b-c' as E } from './x.ts';\nexport { D, E, D as default };\nuse(A);",
			output: "import { A } from './x.ts';\nexport { default as D, 'b-c' as E, default } from './x.ts';\nuse(A);",
			errors: [
				passed('D', "export { default as D } from './x.ts';"),
				passed('E', "export { 'b-c' as E } from './x.ts';"),
			],
		},
		{
			code: "import D, { A as B } from './x.ts';\nexport { default, A, A as C } from './x.ts';\nuse(D, B);",
			output: "import D, { A as B } from './x.ts';\nexport { D as default, B as A, B as C };\nuse(D, B);",
			errors: [
				repeated('D', 'export { D as default };'),
				repeated('B', 'export { B as A };'),
				repeated('B', 'export { B as C };'),
			],
		},
		// A namespace import stays when the default import beside it moves.
		{
			code: "import D, * as N from './x.ts';\nexport { D };\nuse(N);",
			output: "import * as N from './x.ts';\nexport { default as D } from './x.ts';\nuse(N);",
			errors: [passed('D', "export { default as D } from './x.ts';")],
		},
		// Import attributes stay with the source.
		{
			code: "import A from './x.json' with { type: 'json' };\nexport { A };",
			output: "export { default as A } from './x.json' with { type: 'json' };",
			errors: [passed('A', "export { default as A } from './x.json' with { type: 'json' };")],
		},
		// Types.
		{
			code: "import type { A } from './x.ts';\nexport type { A };",
			output: "export type { A } from './x.ts';",
			errors: [passed('A', "export type { A } from './x.ts';")],
		},
		{
			code: "import type { A } from './x.ts';\nexport type { A } from './x.ts';\nexport const a: A = make();",
			output: "import type { A } from './x.ts';\nexport type { A };\nexport const a: A = make();",
			errors: [repeated('A', 'export type { A };')],
		},
		{
			code: "import { type A, B, C } from './x.ts';\nexport { type A, B };\nuse(C);",
			output: "import { C } from './x.ts';\nexport { type A, B } from './x.ts';\nuse(C);",
			errors: [
				passed('A', "export type { A } from './x.ts';"),
				passed('B', "export { B } from './x.ts';"),
			],
		},
		// The kept type keeps its modifier beside a default import.
		{
			code: "import D, { type T, B } from './x.ts';\nexport { B };\nexport const d: T = D;",
			output: "import D, { type T } from './x.ts';\nexport { B } from './x.ts';\nexport const d: T = D;",
			errors: [passed('B', "export { B } from './x.ts';")],
		},
		// A plain export of a value needs a value import.
		{
			code: "import type { A, T } from './x.ts';\nexport { A } from './x.ts';\nexport const a: A = make<T>();",
			output: "import { A, type T } from './x.ts';\nexport { A };\nexport const a: A = make<T>();",
			errors: [repeated('A', 'export { A };')],
		},
		// The module already evaluates before the other one, so the export can move past it.
		{
			code: "import { A, B } from './x.ts';\nimport { C } from './y.ts';\nexport { B };\nuse(A, C);",
			output: "import { A } from './x.ts';\nimport { C } from './y.ts';\nexport { B } from './x.ts';\nuse(A, C);",
			errors: [passed('B', "export { B } from './x.ts';")],
		},
		{
			code: "import './x.ts';\nimport { B } from './x.ts';\nimport './y.ts';\nexport { B };",
			output: "import './x.ts';\nimport './y.ts';\nexport { B } from './x.ts';",
			errors: [passed('B', "export { B } from './x.ts';")],
		},
		// A type import evaluates nothing.
		{
			code: "import { A } from './x.ts';\nimport type { C } from './y.ts';\nexport { A };\nexport type { C };\nexport const c: C = 1;",
			output: "import type { C } from './y.ts';\nexport { A } from './x.ts';\nexport type { C };\nexport const c: C = 1;",
			errors: [passed('A', "export { A } from './x.ts';")],
		},
		{
			code: "import type { A } from './x.ts';\nimport './y.ts';\nexport type { A };",
			output: "import './y.ts';\nexport type { A } from './x.ts';",
			errors: [passed('A', "export type { A } from './x.ts';")],
		},
		// Kept specifiers keep their renames.
		{
			code: "import { A as Z, B } from './x.ts';\nconst c = 1;\nexport { c as d, B };\nuse(Z);",
			output: "import { A as Z } from './x.ts';\nconst c = 1;\nexport { c as d };\nexport { B } from './x.ts';\nuse(Z);",
			errors: [passed('B', "export { B } from './x.ts';")],
		},
		// Every import of the source counts.
		{
			code: "import { A } from './x.ts';\nimport { B } from './x.ts';\nexport { B } from './x.ts';\nuse(A, B);",
			output: "import { A } from './x.ts';\nimport { B } from './x.ts';\nexport { B };\nuse(A, B);",
			errors: [repeated('B', 'export { B };')],
		},
		// The fix keeps the line endings of the file.
		{
			code: "import { A } from './x.ts';\r\nconst c = 1;\r\nexport { c, A };\r\n",
			output: "const c = 1;\r\nexport { c };\r\nexport { A } from './x.ts';\r\n",
			errors: [passed('A', "export { A } from './x.ts';")],
		},
		// Without the import, the first statement would continue on the next line.
		{
			code: "'use client'\nimport { A } from './x.ts'\n\n;[1].map(f)\nexport { A }",
			output: "'use client'\n;[1].map(f)\nexport { A } from './x.ts';",
			errors: [passed('A', "export { A } from './x.ts';")],
		},
		// Other statements request a module too.
		...["export * from './y.ts';", "import y = require('./y.ts');"].map(request => ({
			code: `import { A } from './x.ts';\n${request}\nexport { A };`,
			output: null,
			errors: [
				suggested(
					passed('A', "export { A } from './x.ts';"),
					`${request}\nexport { A } from './x.ts';`,
				),
			],
		})),
		{
			code: "export { A } from './x.ts';\nimport './y.ts';\nimport { A } from './x.ts';\nuse(A);",
			output: null,
			errors: [
				suggested(
					repeated('A', 'export { A };'),
					"export { A };\nimport './y.ts';\nimport { A } from './x.ts';\nuse(A);",
				),
			],
		},
		// The value import would turn the type-only export `T` into a value.
		{
			code: "import type { A } from './x.ts';\nexport { A as T };\nexport { A } from './x.ts';\nexport const a: A = make();",
			output: null,
			errors: [
				suggested(
					repeated('A', 'export { A };'),
					"import { A } from './x.ts';\nexport { A as T };\nexport { A };\nexport const a: A = make();",
				),
			],
		},
		// A kept type stays a type.
		{
			code: "import type { A, T } from './x.ts';\nexport type { A };\nexport const t: T = 1;",
			output: "import type { T } from './x.ts';\nexport type { A } from './x.ts';\nexport const t: T = 1;",
			errors: [passed('A', "export type { A } from './x.ts';")],
		},
		{
			code: "import { A } from './x.ts';\ninterface T { a: 1 }\nexport { type T, A };",
			output: "interface T { a: 1 }\nexport type { T };\nexport { A } from './x.ts';",
			errors: [passed('A', "export { A } from './x.ts';")],
		},
		// Statements without a semicolon.
		{
			code: "import { A } from './x.ts'\nexport { A }",
			output: "export { A } from './x.ts';",
			errors: [passed('A', "export { A } from './x.ts';")],
		},
		// The value import would evaluate `./x.ts` before `./y.ts`.
		{
			code: "import type { A } from './x.ts';\nimport './y.ts';\nexport { A } from './x.ts';\nexport const a: A = 1;",
			output: null,
			errors: [
				suggested(
					repeated('A', 'export { A };'),
					"import { A } from './x.ts';\nimport './y.ts';\nexport { A };\nexport const a: A = 1;",
				),
			],
		},
		// A request before both positions does not matter.
		{
			code: "import './y.ts';\nimport { A } from './x.ts';\nconst c = 1;\nexport { A };",
			output: "import './y.ts';\nconst c = 1;\nexport { A } from './x.ts';",
			errors: [passed('A', "export { A } from './x.ts';")],
		},
		// `export default T` can name an interface, so the import that stays can be erased.
		{
			code: "import { T, A } from './x.ts';\nimport './y.ts';\nexport { A };\nexport default T;\nexport const t: T = 1;",
			output: null,
			errors: [
				suggested(
					passed('A', "export { A } from './x.ts';"),
					"import { T } from './x.ts';\nimport './y.ts';\nexport { A } from './x.ts';\nexport default T;\nexport const t: T = 1;",
				),
			],
		},
		// A request for only inline types can evaluate its module.
		{
			code: "import { A } from './x.ts';\nexport { type T } from './y.ts';\nexport { A };",
			output: null,
			errors: [
				suggested(
					passed('A', "export { A } from './x.ts';"),
					"export { type T } from './y.ts';\nexport { A } from './x.ts';",
				),
			],
		},
		// Neither import of `./x.ts` is sure to evaluate it, so the first evaluation can move behind `./y.ts`.
		{
			code: "import { T, A } from './x.ts';\nimport './y.ts';\nimport { U } from './x.ts';\nexport type { A };\nexport const t: [T, U] = 1;",
			output: null,
			errors: [
				suggested(
					passed('A', "export type { A } from './x.ts';"),
					"import { T } from './x.ts';\nimport './y.ts';\nimport { U } from './x.ts';\nexport type { A } from './x.ts';\nexport const t: [T, U] = 1;",
				),
			],
		},
		// The request moves up past nothing.
		{
			code: "export { A };\nimport { A } from './x.ts';",
			output: "export { A } from './x.ts';\n",
			errors: [passed('A', "export { A } from './x.ts';")],
		},
		// Statements that request no other module do not hold the import in place.
		{
			code: "import type { A } from './x.ts';\nexport interface Props { a: A }\nexport { A } from './x.ts';",
			output: "import { A } from './x.ts';\nexport interface Props { a: A }\nexport { A };",
			errors: [repeated('A', 'export { A };')],
		},
		// Both requests would swap places, but the fixes overlap, so the second one waits for the next pass.
		{
			code: "import { B } from './y.ts';\nimport type { A } from './x.ts';\nexport { B };\nexport { A } from './x.ts';\nexport const a: A = 1;",
			output: "import type { A } from './x.ts';\nexport { B } from './y.ts';\nexport { A } from './x.ts';\nexport const a: A = 1;",
			errors: [passed('B', "export { B } from './y.ts';"), repeated('A', 'export { A };')],
		},
		// `A` can be an interface, so TypeScript can erase the import that stays although `A` is exported.
		{
			code: "import { A, B } from './x.ts';\nimport './y.ts';\nexport { A, B };\nexport const a: A = 1;",
			output: null,
			errors: [
				suggested(
					passed('B', "export { B } from './x.ts';"),
					"import { A } from './x.ts';\nimport './y.ts';\nexport { A };\nexport { B } from './x.ts';\nexport const a: A = 1;",
				),
			],
		},
		// Each rewrite alone keeps the order, but both together would evaluate `./y.ts` first.
		{
			code: "export { A } from './x.ts';\nimport { B } from './x.ts';\nimport './y.ts';\nimport { A } from './x.ts';\nexport { B };\nuse(A);",
			output: "export { A } from './x.ts';\nimport './y.ts';\nimport { A } from './x.ts';\nexport { B } from './x.ts';\nuse(A);",
			errors: [
				suggested(
					repeated('A', 'export { A };'),
					"export { A };\nimport { B } from './x.ts';\nimport './y.ts';\nimport { A } from './x.ts';\nexport { B };\nuse(A);",
				),
				passed('B', "export { B } from './x.ts';"),
			],
		},
		// Moving the only request would evaluate `./y.ts` before `./x.ts`.
		{
			code: "import { A } from './x.ts';\nimport './y.ts';\nexport { A };",
			output: null,
			errors: [
				suggested(
					passed('A', "export { A } from './x.ts';"),
					"import './y.ts';\nexport { A } from './x.ts';",
				),
			],
		},
		// TypeScript can erase the import that stays, so it does not hold the module in place.
		{
			code: "import { A, B } from './x.ts';\nimport './y.ts';\nexport { B };\nexport const a: A = 1;",
			output: null,
			errors: [
				suggested(
					passed('B', "export { B } from './x.ts';"),
					"import { A } from './x.ts';\nimport './y.ts';\nexport { B } from './x.ts';\nexport const a: A = 1;",
				),
			],
		},
		// The module would no longer evaluate.
		{
			code: "import { A } from './x.ts';\nexport type { A };",
			output: null,
			errors: [
				suggested(
					passed('A', "export type { A } from './x.ts';"),
					"export type { A } from './x.ts';",
				),
			],
		},
		// `export default` keeps the first value, while a direct export follows changes. Other names still get a fix.
		{
			code: "import { A, B } from './x.ts';\nexport default A;\nexport { B };",
			output: "import { A } from './x.ts';\nexport default A;\nexport { B } from './x.ts';",
			errors: [
				suggested(
					passed('A', "export { A as default } from './x.ts';"),
					"import { B } from './x.ts';\nexport { A as default } from './x.ts';\nexport { B };",
				),
				passed('B', "export { B } from './x.ts';"),
			],
		},
		// An exported constant that only renames the import is a snapshot too.
		{
			code: "import { A } from './x.ts';\nexport const B = A;",
			output: null,
			errors: [
				suggested(
					passed('A', "export { A as B } from './x.ts';"),
					"export { A as B } from './x.ts';",
				),
			],
		},
		// No rewrite may drop a comment or leave it on another statement.
		...[
			"import { /* a */ A } from './x.ts';\nexport { A };",
			"import { A } from './x.ts';\nexport {\n\t// The plan.\n\tA,\n};",
			"// @ts-expect-error -- No types.\nimport { A } from './x.ts';\nexport { A };",
			"import { A } from './x.ts'; // The plan.\nexport { A };",
			"import { A } from './x.ts'; /* The plan. */ export { A };",
		].map(code => ({
			code,
			output: null,
			errors: [passed('A', "export { A } from './x.ts';")],
		})),
		{
			code: "import { A } from './x.ts';\nexport { A /* a */ } from './x.ts';\nuse(A);",
			output: null,
			errors: [repeated('A', 'export { A };')],
		},
		// A comment above a statement that splits can describe the name that moves away.
		{
			code: "// @ts-expect-error -- No types.\nimport { A, B } from './x.ts';\nexport { A };\nuse(B);",
			output: null,
			errors: [
				suggested(
					passed('A', "export { A } from './x.ts';"),
					"// @ts-expect-error -- No types.\nimport { B } from './x.ts';\nexport { A } from './x.ts';\nuse(B);",
				),
			],
		},
		{
			code: "import { A } from './x.ts';\nconst c = 1;\n/** @deprecated */\nexport { A, c };",
			output: null,
			errors: [
				suggested(
					passed('A', "export { A } from './x.ts';"),
					"const c = 1;\n/** @deprecated */\nexport { c };\nexport { A } from './x.ts';",
				),
			],
		},
		// Other comments stay.
		{
			code: "// License.\n\nimport { A } from './x.ts';\n\n/* The plan. */\nexport { A }; // Public.",
			output: "// License.\n\n\n/* The plan. */\nexport { A } from './x.ts'; // Public.",
			errors: [passed('A', "export { A } from './x.ts';")],
		},
	],
});

OXLINT_RULE_TESTER.run('consistent-re-exports in JSX', CONSISTENT_RE_EXPORTS, {
	valid: [
		{
			code: "import { A } from './x.tsx'; export { A }; export const a = <A />;",
			languageOptions: { parserOptions: { lang: 'tsx' } },
		},
	],
	invalid: [],
});

// Espree omits import attributes for older language versions.
new RuleTester({ languageOptions: { ecmaVersion: 2022 } }).run(
	'consistent-re-exports in ES2022',
	eslintRule(CONSISTENT_RE_EXPORTS),
	{
		valid: ["import { A } from './x.js'; export { A }; use(A);"],
		invalid: [
			{
				code: "import { A } from './x.js';\nexport { A };",
				output: "export { A } from './x.js';",
				errors: [{ messageId: 'passedAlong' }],
			},
		],
	},
);

UNTYPED_RULE_TESTER.run('consistent-re-exports', eslintRule(CONSISTENT_RE_EXPORTS), {
	valid: VALID,
	invalid: [
		{
			code: "import { type A, B, C } from './x.ts';\nexport { type A, B };\nuse(C);",
			output: "import { C } from './x.ts';\nexport { type A, B } from './x.ts';\nuse(C);",
			errors: [{ messageId: 'passedAlong' }, { messageId: 'passedAlong' }],
		},
		{
			code: "import type { A } from './x.ts';\nexport { A } from './x.ts';\nexport const a: A = make();",
			output: "import { A } from './x.ts';\nexport { A };\nexport const a: A = make();",
			errors: [{ messageId: 'repeatedSource' }],
		},
	],
});

interface ReExportError {
	messageId: string;
	data: { name: string; statement: string };
}

function passed(name: string, statement: string): ReExportError {
	return { messageId: 'passedAlong', data: { name, statement } };
}

/** An error whose rewrite is only a suggestion. */
function suggested(error: ReExportError, output: string) {
	const { data } = error;
	return { ...error, suggestions: [{ messageId: 'rewrite', data, output }] };
}

function repeated(name: string, statement: string): ReExportError {
	return { messageId: 'repeatedSource', data: { name, statement } };
}
