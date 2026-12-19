import { eslintRule, TYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NEEDLESS_TYPE_INTERSECTION } from './index.ts';

const GENERIC_OPTIONS = 'declare function use<T>(options: Partial<T> & { traceId: string }): void;';
const CONCRETE_OPTIONS =
	'interface Settings { cwd: string } declare function use(options: Partial<Settings> & { traceId: string }): void;';
const GENERIC_FLAGS =
	'type Flags<T> = { [K in keyof T]: boolean }; type WithTag<T> = Flags<T> & { tag: string };';
const OPEN_KEYS = [
	GENERIC_OPTIONS,
	GENERIC_FLAGS,
	'interface Extra { trace: string } type X<T extends object> = Readonly<Partial<T>> & Extra;',
	'type Identity<U> = U; type X<T> = Partial<Identity<T>> & { trace: string };',
	"type X<T> = Omit<T, 'secret'> & { trace: string };",
	'type X<T, K extends keyof T> = Pick<T, K> & { trace: string };',
];
const FIXED_PICK =
	"type X<T extends { enabled: boolean }> = Pick<T, 'enabled'> & { trace: string };";

OXLINT_RULE_TESTER.run('needless-type-intersection', NEEDLESS_TYPE_INTERSECTION, {
	valid: [
		...OPEN_KEYS,
		// Keyword constituents, such as the primitive of a branded type.
		"type UserId = string & { __brand: 'UserId' };",
		// Type parameters that an interface cannot extend.
		'type X<T> = T & { a: 1 };',
		// The nearest binding wins: a type parameter shadows an outer interface of the same name.
		'interface Base { a: 1 } function f<Base>() { type X = Base & { b: 2 }; }',
		// A constituent that is not an object type literal or a reference.
		"type X = Base & import('./module');",
		'function f<T extends Base>(value: T & Extra): void {}',
		'type Choice = Left | Right; declare const x: Choice & Extra;',
		'type Identity<T> = T; type X = Identity<string> & Extra;',
		'type Id = string & { brand: true }; declare const x: Id & Extra;',
		'type X = (Left | Right) & Extra;',
		'type X<T> = { [K in keyof T]: boolean } & Extra;',
	],
	invalid: [
		inline(CONCRETE_OPTIONS),
		needless(FIXED_PICK, 'X'),
		// A function intersection needs a name to serve as a base, regardless of declaration order.
		needless('type A = (() => void) & { x: 1 }; type B = A & { y: 2 };', 'B'),
		needless('type B = A & { y: 2 }; type A = (() => void) & { x: 1 };', 'B'),
		// The same alias body must be evaluated separately for different type arguments.
		needless(
			'type Tagged<T> = T & Tag; type Id = Tagged<string> & Extra; type X = Tagged<Base> & Extra;',
			'X',
		),
		needless('type X = readonly string[] & { id: string };', 'X'),
		needless('type X = string[] & Extra;', 'X'),
		needless('type X = Base & { a: 1 };', 'X'),
		needless('type X = ns.Base & { a: 1 };', 'X'),
		needless("type X = import('./module').Base & { a: 1 };", 'X'),
		// A name declared in the file that is not a type parameter.
		needless('interface Base { a: 1 } type X = Base & { b: 2 };', 'X'),
		inline(
			'interface SessionOptions { readonly options: Except<Options, Isolation> & { cwd: string }; }',
		),
		inline(
			"function configure(tools?: ToolFeatures & Pick<CodexSettings, 'allowedDomains'>) {}",
		),
		inline('type X = (Base & { a: 1 }) | null;'),
		inline('declare function read(): Promise<Base & Extra>;'),
		inline('type X<T extends Base & Extra> = T;'),
		// One report for a grouped intersection, even with nested parentheses.
		needless('type X = (A & B) & C;', 'X'),
		inline('type X<T> = T & (A & B);'),
		inline('type Fields = { [K in "a" | "b"]: number }; declare const x: Fields & Extra;'),
		inline('declare const x: { a: 1 } & { b: 2 };'),
		{
			code: 'type X = Box<A & B> & Extra;',
			errors: [{ messageId: 'needlessIntersection' }, { messageId: 'inlineIntersection' }],
		},
	],
});

TYPED_RULE_TESTER.run('needless-type-intersection', eslintRule(NEEDLESS_TYPE_INTERSECTION), {
	valid: [
		...OPEN_KEYS,
		'type C<T> = T extends string ? { a: string } : { b: number }; type X<T> = C<T> & { tag: boolean };',
		'declare const x: ReturnType<() => string> & { tag: string };',
		'declare const x: ReturnType<() => { a: 1 } | { b: 2 }> & { tag: string };',
		'function f<T extends object>(x: T & { a: string }) {}',
		'type Id = string & { brand: true }; declare const x: Id & { tag: string };',
	],
	invalid: [
		inline(CONCRETE_OPTIONS),
		needless(FIXED_PICK, 'X'),
		needless(
			"interface Schema { config: { cwd: string } } type Config = Schema['config']; type X = Config & { trace: string };",
			'X',
		),
		inline(
			"interface Settings { a: string; b: number } declare const x: Pick<Settings, 'a'> & { c: boolean };",
		),
	],
});

function inline(code: string) {
	return { code, errors: [{ messageId: 'inlineIntersection' }] };
}

function needless(code: string, name: string) {
	return { code, errors: [{ messageId: 'needlessIntersection', data: { name } }] };
}
