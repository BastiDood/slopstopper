import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { PREFER_SWITCH } from './index.ts';

OXLINT_RULE_TESTER.run('prefer-switch', PREFER_SWITCH, {
	valid: [
		'function f(x) { if (x === 1 && ready()) return; if (x === 1 || x === 2) emit(); }',
		'if (x === 1) {} else { prepare(); if (x === 2) {} }',
		'if (a[i] === 1) {} else if (a[j] === 2) {}',
		'if (getKind() === 1) {} else if (getKind() === 2) {}',
		'if (x % 4 === 1) {} else if (x % 5 === 2) {}',
		'const group = [1,2]; group.push(3); if(group.includes(x)) a(); else if(x===4) b();',
		'function f(Set) { if (new Set([1,2]).has(x)) a(); else if (x===3) b(); }',
		'const result = a===1 ? 1 : b===2 ? 2 : 3;',
		'const result = a===1 ? 1 : a===1 ? 2 : 3;',
		'if ([1,2].includes(x)) a(); else if(x===2) b();',
		// Tests that do not compare one discriminant with `===`.
		'if (x == 1) {} else if (x == 2) {}',
		'if (x === 1 || y === 2) {} else if (x === 3) {}',
		// Comparisons against `null` and `undefined` guard values instead of naming cases.
		'if (x === undefined) {} else if (x === null) {}',
		// Different member chains.
		'if (a.b === 1) {} else if (a.c === 2) {}',
		// An unlabeled `break` would target the new `switch`.
		'while (true) { if (x === 1) {} else if (x === 2) { if (y) break; } }',
		// An independent sibling's `else` can also run after the preceding case.
		'function f(x: number) { if (x === 1) a(); if (x === 2) b(); else c(); }',
		// An independent case must remain separate when one of its alternatives can match an earlier case.
		'function f(x: number) { if (x === -0) a(); if (x === 0 || x === 1) b(); }',
		// A split on one value belongs to `merge-exclusive-branches`.
		'function f() { if (x === 1) return; if (x !== 1) return; g(); }',
		'function f() { if (x === 1 && p) return; if (x !== 1) return; g(); }',
		// A template literal names the same case as the equal string literal.
		"if (x === 'a') {} else if (x === `a`) {}",
	],
	invalid: [
		{
			code: 'if (a[k] === 1) {} else if (a[k] === 2) {}',
			output: null,
			errors: mayChange('a[k]'),
		},
		{ code: 'if (x === 1) {} else { if (x === 2) {} }', output: null, errors: mayChange('x') },
		{
			code: 'if ((flags & MASK) === 1) {} else if ((flags & MASK) === 2) {}',
			output: null,
			errors: mayChange('flags & MASK'),
		},
		{
			code: 'if (x % 10 === 1) {} else if (x % 10 === 2) {}',
			output: null,
			errors: mayChange('x % 10'),
		},
		{
			code: 'export function f(x) { if (typeof x === "string") return 1; if (typeof x === "number") return 2; }',
			output: 'export function f(x) { switch (typeof x) {\n\tcase "string":\n\t\treturn 1;\n\tcase "number":\n\t\treturn 2;\n} }',
			errors: on('typeof x'),
		},
		{
			code: 'export function f(x) { if ((x===1 || x===2) && ready()) return 1; if (x===3) return 2; }',
			output: 'export function f(x) { switch (x) {\n\tcase 1:\n\tcase 2:\n\t\tif (ready()) return 1;\n\t\tbreak;\n\tcase 3:\n\t\treturn 2;\n} }',
			errors: on('x'),
		},
		{
			code: 'const result = x===1 ? a : x===2 ? b : x===3 ? c : d;',
			output: null,
			errors: [{ messageId: 'switch-expression' }],
		},
		{
			code: 'const group = new Set([1,2]); if (group.has(x)) a(); else if ([3,4].includes(x)) b();',
			output: null,
			errors: [{ messageId: 'switch-membership' }],
		},
		{
			code: 'if ([1,2].includes(x) || x===3) a(); else if(x===4) b();',
			output: null,
			errors: [{ messageId: 'switch-membership' }],
		},
		{
			code: 'export function f(x) { if (x===1) return `a\nb`; if (x===2) return 2; }',
			output: null,
			errors: on('x'),
		},
		{
			code: 'function f(x) { if (x===1 && (arguments[0]=2,false)) return 1; if (x===2) return 2; }',
			output: null,
			errors: mayChange('x'),
		},
		{
			code: "function f() { let i=0; const o={get kind(){return ++i===1?'other':'b'}}; if(o.kind==='a')return 1; if(o.kind==='b')return 2; return 3; }",
			output: null,
			errors: mayChange('o.kind'),
		},
		{
			code: "function f(o) { if(o.kind==='a' && (o.kind='b',false))return 1; if(o.kind==='b')return 2; return 3; }",
			output: null,
			errors: mayChange('o.kind'),
		},
		{
			code: lines(
				'export function collect(decision: string) {',
				"\tif (decision === 'failed') failed.push(item);",
				"\tif (decision === 'unresolved') unresolved.push(item);",
				'}',
			),
			output: lines(
				'export function collect(decision: string) {',
				'\tswitch (decision) {',
				"\t\tcase 'failed':",
				'\t\t\tfailed.push(item);',
				'\t\t\tbreak;',
				"\t\tcase 'unresolved':",
				'\t\t\tunresolved.push(item);',
				'\t}',
				'}',
			),
			errors: on('decision'),
		},
		{
			code: lines(
				'export function f(x: number) {',
				'\tif (x === 1 || x === 2) a();',
				'\tif (x === 3 && ready()) return;',
				'\tif (x === 4) b();',
				'\tif (x !== 4) c();',
				'}',
			),
			output: lines(
				'export function f(x: number) {',
				'\tswitch (x) {',
				'\t\tcase 1:',
				'\t\tcase 2:',
				'\t\t\ta();',
				'\t\t\tbreak;',
				'\t\tcase 3:',
				'\t\t\tif (ready()) return;',
				'\t\t\tbreak;',
				'\t\tcase 4:',
				'\t\t\tb();',
				'\t}',
				'\tif (x !== 4) c();',
				'}',
			),
			errors: on('x'),
		},
		{
			code: 'function f(x: number) { if (x === 1) x = 2; if (x === 2) b(); }',
			output: null,
			errors: checkCases('x'),
		},
		{
			code: 'function f(node: Node) { if (node.type === 1) a(); if (node.type === 2) b(); }',
			output: null,
			errors: checkCases('node.type'),
		},
		{
			code: 'export function f(x: number) { if (x === 1) eval("x = 2"); if (x === 2) b(); }',
			output: null,
			errors: checkCases('x'),
		},
		{
			code: 'export function f(x: number) { if (x === 1) write(`a\nb`); if (x === 2) b(); }',
			output: null,
			errors: on('x'),
		},
		{
			code: 'const ONE = 1; enum Kind { Two = 2 } export function f(x: number) { if (x === ONE) a(); if (x === Kind.Two) b(); }',
			output: null,
			errors: checkCases(
				'x',
				'const ONE = 1; enum Kind { Two = 2 } export function f(x: number) { switch (x) {\n\tcase ONE:\n\t\ta();\n\t\tbreak;\n\tcase Kind.Two:\n\t\tb();\n} }',
			),
		},
		// A global may change between the tests, so the rewrite is a suggestion. `||` alternatives become stacked cases.
		{
			code: 'if (x === 1 || x === 2) {} else if (x === 3) {}',
			errors: mayChange('x', 'switch (x) {\n\tcase 1:\n\tcase 2:\n\t\tbreak;\n\tcase 3:\n}'),
		},
		{ code: "if ('a' === x) {} else if ('b' === x) {}", errors: mayChange('x') },
		// A test `x === A && <rest>` names case `A`, whose body checks the rest.
		{
			code: 'if (x === 1 && y === 2) {} else if (x === 3 && y === 4) {}',
			errors: mayChange(
				'x',
				'switch (x) {\n\tcase 1:\n\t\tif (y === 2) {}\n\t\tbreak;\n\tcase 3:\n\t\tif (y === 4) {}\n}',
			),
		},
		// A failed rest breaks out of the case, because no later test can hold for the same value.
		{
			code: lines(
				'export function f(x: number) {',
				'\tif (x === 1 && p) {',
				'\t\ta();',
				'\t} else if (x === 2) {',
				'\t\tb();',
				'\t}',
				'}',
			),
			output: lines(
				'export function f(x: number) {',
				'\tswitch (x) {',
				'\t\tcase 1:',
				'\t\t\tif (p) {',
				'\t\t\t\ta();',
				'\t\t\t}',
				'\t\t\tbreak;',
				'\t\tcase 2:',
				'\t\t\tb();',
				'\t}',
				'}',
			),
			errors: on('x'),
		},
		{
			code: 'export function f(x: number) { if (x === 1 && p && q) return 1; if (x === 2) return 2; }',
			output: 'export function f(x: number) { switch (x) {\n\tcase 1:\n\t\tif (p && q) return 1;\n\t\tbreak;\n\tcase 2:\n\t\treturn 2;\n} }',
			errors: on('x'),
		},
		// A trailing guard would have to run when a rest fails, so it stays after the `switch`.
		{
			code: lines(
				'export function f(x: number) {',
				'\tif (x === 1) return 1;',
				'\tif (x === 2 && p) return 2;',
				'\tif (x !== 3) return 0;',
				'\treturn 3;',
				'}',
			),
			output: lines(
				'export function f(x: number) {',
				'\tswitch (x) {',
				'\t\tcase 1:',
				'\t\t\treturn 1;',
				'\t\tcase 2:',
				'\t\t\tif (p) return 2;',
				'\t}',
				'\tif (x !== 3) return 0;',
				'\treturn 3;',
				'}',
			),
			errors: on('x'),
		},
		// A final `else` would also have to run when a rest fails, so there is no rewrite.
		{
			code: 'export function f(x: number) { if (x === 1 && p) a(); else if (x === 2) b(); else c(); }',
			output: null,
			errors: [{ messageId: 'preferSwitchConditionalElse', data: { discriminant: 'x' } }],
		},
		// Member reads require a review for getters. A block that declares a name keeps its braces, and the final `else` becomes `default`.
		{
			code: lines(
				'class A {',
				"\tkind = '';",
				'\tm() {',
				"\t\tif (this.kind === 'a') {",
				'\t\t\tconst y = 1;',
				'\t\t\tg(y);',
				"\t\t} else if (this.kind === 'b') {",
				'\t\t\tg(2);',
				'\t\t} else {',
				'\t\t\tg(3);',
				'\t\t}',
				'\t}',
				'}',
			),
			errors: mayChange(
				'this.kind',
				lines(
					'class A {',
					"\tkind = '';",
					'\tm() {',
					'\t\tswitch (this.kind) {',
					"\t\t\tcase 'a': {",
					'\t\t\t\tconst y = 1;',
					'\t\t\t\tg(y);',
					'\t\t\t\tbreak;',
					'\t\t\t}',
					"\t\t\tcase 'b':",
					'\t\t\t\tg(2);',
					'\t\t\t\tbreak;',
					'\t\t\tdefault:',
					'\t\t\t\tg(3);',
					'\t\t}',
					'\t}',
					'}',
				),
			),
		},
		{
			code: "if (a.b.c === 1) {} else if (a.b['c'] === 2) {}",
			errors: mayChange('a.b.c', 'switch (a.b.c) {\n\tcase 1:\n\t\tbreak;\n\tcase 2:\n}'),
		},
		{
			code: 'if (a[0] === 1) {} else if (a[0] === 2) {}',
			errors: mayChange('a[0]', 'switch (a[0]) {\n\tcase 1:\n\t\tbreak;\n\tcase 2:\n}'),
		},
		{
			code: 'if (a?.b === 1) {} else if (a.b === 2) {}',
			errors: mayChange('a?.b', 'switch (a?.b) {\n\tcase 1:\n\t\tbreak;\n\tcase 2:\n}'),
		},
		{ code: 'if ((x) === 1) {} else if (x! === 2) {}', errors: mayChange('x') },
		{
			code: 'class A extends B { m() { if (super.k === 1) {} else if (super.k === 2) {} } }',
			errors: mayChange(
				'super.k',
				'class A extends B { m() { switch (super.k) {\n\tcase 1:\n\t\tbreak;\n\tcase 2:\n} } }',
			),
		},
		{
			code: 'class A { #k = 0; m() { if (this.#k === 1) {} else if (this.#k === 2) {} } }',
			errors: mayChange(
				'this.#k',
				'class A { #k = 0; m() { switch (this.#k) {\n\tcase 1:\n\t\tbreak;\n\tcase 2:\n} } }',
			),
		},
		// Only the leading run that fits counts.
		{
			code: 'if (x === 1) {} else if (x === 2) {} else if (y === 3) {} else {}',
			errors: mayChange('x'),
		},
		// A chain that fails at its head can still start at a later `else if`, whose `switch` gets its own block.
		{
			code: 'if (y) {} else if (x === 1) {} else if (x === 2) {}',
			errors: mayChange(
				'x',
				'if (y) {} else {\n\tswitch (x) {\n\t\tcase 1:\n\t\t\tbreak;\n\t\tcase 2:\n\t}\n}',
			),
		},
		// ... but no rewrite exists when it continues past its chain into the next statement.
		{
			code: 'export function f(x: number) { if (y) return 0; else if (x === 1) return 1; if (x === 2) return 2; }',
			output: null,
			errors: on('x'),
		},
		// An `if` outside any statement list, such as a loop body without a block, forms a list of its own.
		{
			code: 'while (o.c) if (o.k === 1) a(); else if (o.k === 2) b();',
			errors: mayChange(
				'o.k',
				'while (o.c) switch (o.k) {\n\tcase 1:\n\t\ta();\n\t\tbreak;\n\tcase 2:\n\t\tb();\n}',
			),
		},
		// A class declaration in a case body gets a block, like any block-scoped declaration.
		{
			code: 'if (x === 1) { class C {} } else if (x === 2) {}',
			errors: mayChange(
				'x',
				'switch (x) {\n\tcase 1: {\n\t\tclass C {}\n\t\tbreak;\n\t}\n\tcase 2:\n}',
			),
		},
		// Two independent runs in one `if` chain.
		{
			code: 'if (x === 1) {} else if (x === 2) {} else if (y === 1) {} else if (y === 2) {}',
			errors: [...mayChange('x'), ...mayChange('y')],
		},
		// Adjacent `if` statements form a chain when every consequent but the last always exits.
		{
			code: 'function f() { if (x === 1) throw e; if (x === 2) g(); }',
			errors: mayChange('x'),
		},
		// The chain ends at an `if` with an `else`, or at an exit whose test does not compare the discriminant.
		{
			code: 'export function f(x: number) { if (x === 1) return 1; if (x === 2) return 2; if (y) a(); else b(); }',
			output: 'export function f(x: number) { switch (x) {\n\tcase 1:\n\t\treturn 1;\n\tcase 2:\n\t\treturn 2;\n} if (y) a(); else b(); }',
			errors: on('x'),
		},
		{
			code: 'export function f(x: number) { if (x === 1) return 1; if (x === 2) return 2; if (y) return 3; return 4; }',
			output: 'export function f(x: number) { switch (x) {\n\tcase 1:\n\t\treturn 1;\n\tcase 2:\n\t\treturn 2;\n} if (y) return 3; return 4; }',
			errors: on('x'),
		},
		// The case body runs before the complement's test, so the rewrite is a suggestion.
		{
			code: lines(
				'export function f(x: number) {',
				'\tif (x === 1) return;',
				'\tif (x === 2) a();',
				'\tif (x !== 2) b();',
				'}',
			),
			errors: mayChange(
				'x',
				lines(
					'export function f(x: number) {',
					'\tswitch (x) {',
					'\t\tcase 1:',
					'\t\t\treturn;',
					'\t\tcase 2:',
					'\t\t\ta();',
					'\t\t\tbreak;',
					'\t\tdefault:',
					'\t\t\tb();',
					'\t}',
					'}',
				),
			),
		},
		// A trailing guard adds a case whose body is every later statement, after the rest of the guard's test.
		{
			code: lines(
				'function f(node: Node) {',
				"\tif (node.type === 'Identifier') {",
				'\t\tg();',
				'\t\treturn true;',
				'\t}',
				"\tif (node.type !== 'MemberExpression' || node.property.type === 'PrivateIdentifier') {",
				'\t\treturn false;',
				'\t}',
				'\tconst { object } = node;',
				'\treturn h(object);',
				'}',
			),
			errors: mayChange(
				'node.type',
				lines(
					'function f(node: Node) {',
					'\tswitch (node.type) {',
					"\t\tcase 'Identifier':",
					'\t\t\tg();',
					'\t\t\treturn true;',
					"\t\tcase 'MemberExpression': {",
					"\t\t\tif (node.property.type === 'PrivateIdentifier') {",
					'\t\t\t\treturn false;',
					'\t\t\t}',
					'\t\t\tconst { object } = node;',
					'\t\t\treturn h(object);',
					'\t\t}',
					'\t\tdefault:',
					'\t\t\treturn false;',
					'\t}',
					'}',
				),
			),
		},
		{
			code: 'function f() { if (x === 1) return; if (x !== 2) return; g(); }',
			errors: mayChange('x'),
		},
		// No rewrite exists when parentheses group the guard's case with the rest of its test, ...
		{
			code: 'export function f(x: number) { if (x === 1) return 1; if (x === 2) return 2; if ((x !== 3 || a) || b) return 0; g(); }',
			output: null,
			errors: on('x'),
		},
		// ... or when a later statement is a module declaration, which leaves the suggestion nothing to offer.
		{
			code: "if (x === 1) throw a; if (x === 2) throw b; if (x !== 3) throw c; import y from 'y';",
			errors: [
				{
					messageId: 'preferSwitchMayChange',
					data: { discriminant: 'x' },
					suggestions: [],
				},
			],
		},
		// A comment between a test and its consequent would be dropped, so there is no rewrite.
		{
			code: 'export function f(x: number) { if (x === 1) /* one */ return 1; if (x === 2) return 2; }',
			output: null,
			errors: on('x'),
		},
		// A `continue` keeps its target.
		{
			code: 'for (const x of xs) { if (x === 1) { continue; } else if (x === 2) {} }',
			output: 'for (const x of xs) { switch (x) {\n\tcase 1:\n\t\tcontinue;\n\tcase 2:\n} }',
			errors: on('x'),
		},
		// A `break` whose target sits inside the branch, or a labeled `break`, keeps its target.
		{
			code: 'if (x === 1) { for (;;) { break; } } else if (x === 2) {}',
			errors: mayChange('x'),
		},
		{
			code: 'outer: for (;;) { if (x === 1) { break outer; } else if (x === 2) {} }',
			errors: mayChange('x'),
		},
	],
});

function lines(...text: string[]) {
	return text.join('\n');
}

function on(discriminant: string) {
	return [{ messageId: 'preferSwitch', data: { discriminant } }];
}

function mayChange(discriminant: string, output?: string) {
	return suggestion('preferSwitchMayChange', { discriminant, output });
}

function checkCases(discriminant: string, output?: string) {
	return suggestion('preferSwitchCheckCases', { discriminant, output });
}

interface ExpectedSuggestion {
	discriminant: string;
	output: string | undefined;
}

function suggestion(messageId: string, { discriminant, output }: ExpectedSuggestion) {
	const error = { messageId, data: { discriminant } };
	return typeof output === 'undefined'
		? [error]
		: [
				{
					...error,
					suggestions: [{ messageId: 'rewriteAsSwitch', data: { discriminant }, output }],
				},
			];
}
