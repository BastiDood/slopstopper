import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { GROUP_RELATED_STATEMENTS } from './index.ts';

OXLINT_RULE_TESTER.run('group-related-statements', GROUP_RELATED_STATEMENTS, {
	valid: [
		'function f() {\nif (!ok) return; // eslint-disable-next-line no-undef\nconst x = missing;\n}',
		'function f() {\nif (v) check(v); // left\nconst next = load(); /* right */ finish(next);\n}',
		'function f() {\nif (!ok) return; /* note */\n// leading\nconst x = read();\n}',
		'function f() {\nconst valid = read();\nconst message = "ready";\nif (!valid) return;\nreturn message;\n}',
		'function f() {\nconst item = get();\nif (items.some(x => x === item)) return;\n}',
		'const value = get();\n\nconst key = keyOf(value);',
		'function f() { const x = 1; if (x) return; const y = 2; }',
		'function f() {\nconst x = get();\n\nregister(() => use(x));\n}',
		'function f() {\nconst x = get();\n\nreturn {x: 1};\n}',
		'function f() {\nconst x = get();\n\nconst y = other<typeof x>();\n}',
		'function f() {\nconst x = get();\n\nif (debug) { const x = other(); use(x); }\n}',
		'function f() {\nconst x = get();\n\n// detached\n\nreturn x;\n}',
		'function f() {\nconst x = get();\nif (!x) return;\n\nreturn summarize(x);\n}',
		'function f() {\nconst realIp = headers.get("ip");\nif (realIp) log(realIp);\n\nconst id = read();\nif (!id) return;\n}',
	],
	invalid: [
		{
			name: 'derivation, check, new work, and terminal consumption',
			code: 'function f() {\nconst {id} = read();\n\nconst x = get(id);\n\nif (!x) return;\nconst y = parse(x);\n\nreturn y;\n}',
			output: 'function f() {\nconst {id} = read();\nconst x = get(id);\nif (!x) return;\n\nconst y = parse(x);\nreturn y;\n}',
			errors: [
				{ messageId: 'derivation' },
				{ messageId: 'validation' },
				{ messageId: 'after-control' },
				{ messageId: 'result' },
			],
		},
		{
			name: 'three independent inputs converge at the same guard',
			code: 'function f() {\nconst x = a();\n\nconst y = b();\n\nconst z = c();\nif (!check(x,y,z)) return;\n}',
			output: 'function f() {\nconst x = a();\nconst y = b();\nconst z = c();\nif (!check(x,y,z)) return;\n}',
			errors: [{ messageId: 'inputs' }, { messageId: 'inputs' }],
		},
		{
			name: 'a read in a branch body does not determine whether it runs',
			code: 'function f() {\nconst x = get();\nif (debug) log(x);\n}',
			output: 'function f() {\nconst x = get();\n\nif (debug) log(x);\n}',
			errors: [{ messageId: 'independent-control' }],
		},
		{
			name: 'collection and loop, then a new operation',
			code: 'function f() {\nconst rows = get();\n\nfor (const row of rows) log(row);\nconst next = start();\n}',
			output: 'function f() {\nconst rows = get();\nfor (const row of rows) log(row);\n\nconst next = start();\n}',
			errors: [{ messageId: 'iteration' }, { messageId: 'after-control' }],
		},
		{
			name: 'a mutation in a loop body constructs its accumulator',
			code: 'function f() {\nconst xs = [];\n\nfor (const row of rows) xs.push(row);\n\nreturn xs;\n}',
			output: 'function f() {\nconst xs = [];\nfor (const row of rows) xs.push(row);\n\nreturn xs;\n}',
			errors: [{ messageId: 'construction' }],
		},
		{
			name: 'a conditional write constructs the preceding value',
			code: 'function f() {\nconst payload = {};\n\nif (id) payload.id = id;\n}',
			output: 'function f() {\nconst payload = {};\nif (id) payload.id = id;\n}',
			errors: [{ messageId: 'construction' }],
		},
		{
			name: 'declaration and initialization inside a try',
			code: 'function f() {\nlet value;\n\ntry { value = load(); } catch { return; }\n}',
			output: 'function f() {\nlet value;\ntry { value = load(); } catch { return; }\n}',
			errors: [{ messageId: 'construction' }],
		},
		{
			name: 'independent statement lists inside a switch',
			code: 'function f() {\nconst k = kind();\n\nswitch(k) { case 1: const err = Error();\n\nthrow err; }\n}',
			output: 'function f() {\nconst k = kind();\nswitch(k) { case 1: const err = Error();\nthrow err; }\n}',
			errors: [{ messageId: 'validation' }, { messageId: 'result' }],
		},
		{
			name: 'leading comments, CRLF, and indentation',
			code: 'function f() {\r\n\tif (!ok) return;\r\n\t// eslint-disable-next-line example\r\n\tconst id = read();\r\n}',
			output: 'function f() {\r\n\tif (!ok) return;\r\n\r\n\t// eslint-disable-next-line example\r\n\tconst id = read();\r\n}',
			errors: [{ messageId: 'after-control' }],
		},
	],
});

UNTYPED_RULE_TESTER.run('group-related-statements', eslintRule(GROUP_RELATED_STATEMENTS), {
	valid: ['function f(){const x = read();\n\nconst y = deferred(() => x);}'],
	invalid: [
		{
			code: 'function f(){const x = read()\n\nreturn x}',
			output: 'function f(){const x = read()\nreturn x}',
			errors: [{ messageId: 'result' }],
		},
	],
});
