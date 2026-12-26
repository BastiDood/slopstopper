import { eslintRule, UNTYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';
import { OXLINT_RULE_TESTER } from '#testing/oxlint-rule-tester.ts';

import { NO_DILUTED_NARROWING } from './index.ts';

const CAN_NOTIFY = `class Account {
	#needsConsent = false;
	canNotify({ email }: Team, hasConsent: boolean) {
		const isAllowed = hasConsent || !this.#needsConsent;
		return typeof email !== 'undefined' && isAllowed;
	}
}`;

const IS_LISTED = `class Account {
	id: string | null = null;
	isListed({ members }: Team) {
		return this.id !== null && members.has(this.id);
	}
	async open(team: Team, options: Options) {
		if (this.id === null || !team.members.has(this.id)) return;
		return await loadProfile(team, this.id, options);
	}
}`;

OXLINT_RULE_TESTER.run('no-diluted-narrowing', NO_DILUTED_NARROWING, {
	valid: [
		{
			name: 'returns the value under an unrelated condition',
			code: `class Account {
	#needsConsent = false;
	emailOf({ email }: Team, hasConsent: boolean) {
		if (this.#needsConsent && !hasConsent) return;
		return email;
	}
}`,
		},
		{
			name: 'returns the narrowed field',
			code: `class Account {
	id: string | null = null;
	idIn({ members }: Team) {
		if (this.id !== null && members.has(this.id)) return this.id;
	}
	async open(team: Team, options: Options) {
		const id = this.idIn(team);
		if (typeof id === 'undefined') return;
		return await loadProfile(team, id, options);
	}
}`,
		},
		{
			name: 'decides something other than the value',
			code: `function isEmpty(value: string | undefined) { return typeof value === 'undefined' || value === ''; }
function render(title: string | undefined) { if (!isEmpty(title)) printHeader(); }`,
		},
		{
			name: 'exported emptiness check whose other operand reads the value',
			code: "export function isEmpty(value: string | undefined) { return value === undefined || value === ''; }",
		},
		{
			name: 'exported check that guards a read of the same value',
			code: 'export function isActive({ user }: Session, now: number) { return user !== null && user.expiry > now; }',
		},
		{
			name: 'exported check that passes on the object that holds the value',
			code: 'export const isFresh = (entry: Entry, now: number) => entry.email !== undefined && isRecent(entry, now);',
		},
		{
			name: 'alias of the checked value guards another read',
			code: 'export function isFresh(entry: Entry, now: number) { const { email } = entry; return email !== undefined && email.time > now; }',
		},
		{
			name: 'private helper whose visible callers never use the value again',
			code: `function canShow({ title }: Props, compact: boolean) { return title !== undefined && !compact; }
function render(props: Props) { if (canShow(props, false)) printHeader(); }`,
		},
		{
			name: 'TypeScript infers the predicate',
			code: 'const isPresent = (x: string | null) => x !== null; function run(name: string | null) { if (isPresent(name)) name!.trim(); }',
		},
		{
			name: 'TypeScript infers the predicate of a discriminant',
			code: "const isCircle = (shape: Shape) => shape.kind === 'circle'; function run(shape: Shape) { if (isCircle(shape) && shape.kind === 'circle') use(shape); }",
		},
		{
			name: 'the value is checked again only where nothing is proven',
			code: `function ready(e: Entry, ok: boolean) { return e.value !== null && ok; }
function run(entry: Entry) {
	if (ready(entry, ok)) start(); else if (entry.value === null) fail();
	entry.value!.a;
}`,
		},
		{
			name: 'a disjunction proves nothing when it holds',
			code: 'function either(e: Entry, ok: boolean) { return e.value !== null || ok; } function run(entry: Entry) { if (either(entry, ok)) entry.value?.a; }',
		},
		{
			name: 'another value is checked again',
			code: 'function ready(e: Entry, ok: boolean) { return e.value !== null && ok; } function run(entry: Entry, other: Entry) { if (ready(entry, ok)) other.value!.a; }',
		},
		{
			name: 'a reassigned argument can hold another value',
			code: 'function ready(e: Entry, ok: boolean) { return e.value !== null && ok; } let entry = a; entry = b; if (ready(entry, ok)) entry.value!.a;',
		},
		{
			name: 'a default replaces the value that the caller holds',
			code: 'export function ready({ value = null }: Entry, ok: boolean) { return value !== null && ok; }',
		},
		{
			name: 'the outcome proves absence',
			code: 'export function isIdle({ timer }: State, paused: boolean) { return timer === null && paused; }',
		},
		{
			name: 'an inline callback answers to its caller',
			code: 'items.some(({ value }) => value !== null && enabled);',
		},
		{
			name: 'an interface can require the boolean',
			code: 'class A implements Rule { accepts({ value }: Entry, ok: boolean) { return value !== null && ok; } }',
		},
		{
			name: 'an override follows the contract of its base',
			code: 'class A extends B { override accepts({ value }: Entry, ok: boolean) { return value !== null && ok; } }',
		},
		{
			name: 'several checked values have no single value to return',
			code: 'export function hasRange({ start, end }: Range) { return start !== null && end !== null; }',
		},
		{
			name: 'the function returns a value',
			code: 'export function label({ name }: User, ok: boolean) { return ok && name !== null && { name }; }',
		},
		{
			name: 'a sibling that repeats only the absence check has its own reason',
			code: `class Task {
	#result?: Result;
	#errors: Error[] = [];
	get completed() { return typeof this.#result !== 'undefined'; }
	failed(limit: number) { return typeof this.#result !== 'undefined' && this.#errors.length > limit; }
	result() { if (typeof this.#result !== 'undefined') use(this.#result); }
}`,
		},
		{
			name: 'a sibling that repeats the condition without the value',
			code: `class Plan {
	isListed({ members }: Entry) { return this.id !== null && members.has(this.id); }
	log({ members }: Entry) { if (this.id !== null && members.has(this.id)) print('stored'); }
}`,
		},
		{
			name: 'a guard with side effects is more than a predicate',
			code: 'export function ready({ value }: Entry, ok: boolean) { log(ok); return value !== null && ok; }',
		},
		{
			name: 'a named test that reads itself ends',
			code: 'function f() { const a = !a; return a; } function g() { const a = !b; const b = !a; return a; }',
		},
		{
			name: 'a stored result that reads itself ends',
			code: 'function ready(e: Entry, ok: boolean) { return e.value !== null && ok; } function run(entry: Entry) { var r = ready(entry, ok) && r; const s = ready(entry, ok) && s; return s; }',
		},
		{
			name: 'a TypeScript `private` method has no unseen callers',
			code: 'export class A { private ready({ value }: Entry, ok: boolean) { return value !== null && ok; } }',
		},
		{
			name: 'a `#private` method has no unseen callers',
			code: 'export class A { #ready({ value }: Entry, ok: boolean) { return value !== null && ok; } }',
		},
		{
			name: 'a variable with a written function type follows a contract',
			code: 'export const accepts: Accept = ({ value }, ok: boolean) => value !== null && ok;',
		},
		{
			name: 'a field with a written function type follows a contract',
			code: 'export class A { accepts: Accept = ({ value }, ok: boolean) => value !== null && ok; }',
		},
		{
			name: 'the other condition calls a method of the object that holds the value',
			code: 'export const isFresh = (entry: Entry, now: number): boolean => entry.email !== null && entry.isRecent(now);',
		},
		{
			name: 'the other condition reads the same object',
			code: 'export const isOpen = ({ startedAt, endedAt }: Job, ok: boolean): boolean => startedAt !== null && ok && endedAt.done;',
		},
		{
			name: 'the other condition reads a copy of the object',
			code: 'export function isFresh(entry: Entry, now: number): boolean { const { ...copy } = entry; return entry.email !== null && isRecent(copy, now); }',
		},
		{
			name: 'the last operand can be a value of another type',
			code: 'export const Header = ({ title }: Props, ctx: Ctx) => title !== null && renderHeader(ctx);',
		},
		{
			name: 'TypeScript infers the predicate of two absence checks',
			code: 'const isPresent = (x: X) => x !== null && x !== undefined; function run(name: X) { if (isPresent(name)) name!.trim(); }',
		},
		{
			name: 'a sibling only writes the field',
			code: 'class Cache { #cache: Data | null = null; #version = 0; isStale({ version }: Src) { return this.#cache !== null && this.#version !== version; } refresh({ version }: Src) { if (this.#cache !== null && this.#version !== version) this.#cache = null; } }',
		},
		{
			name: 'a sibling tests another parameter',
			code: 'class A { ready(force: boolean, ok: boolean) { return this.d !== null && ok; } read(force: boolean) { if (this.d !== null && force) use(this.d); } }',
		},
		{
			name: 'the value is written before it is checked again',
			code: 'class Conn { #socket: Socket | null = null; get open() { return this.#socket !== null; } async reopen() { if (this.open) { this.#socket = connect(); if (this.#socket === null) fail(); } } }',
		},
		{
			name: 'another task can change the value before it is checked again',
			code: 'class Conn { #socket: Socket | null = null; get open() { return this.#socket !== null; } async close() { if (!this.open) return; await flush(); this.#socket?.close(); } }',
		},
		{
			name: 'a callback checks the value later',
			code: 'class Conn { #socket: Socket | null = null; get open() { return this.#socket !== null; } close() { if (this.open) setTimeout(() => this.#socket?.close()); } }',
		},
		{
			name: 'a method moves the object to another state',
			code: "class Lexer { char = ''; #atSlash() { return this.char === '/'; } skip() { if (this.#atSlash()) { this.advance(); if (this.char === '/') this.line(); } } }",
		},
		{
			name: 'loose `typeof` equality leaves `null`',
			code: "function ready(e: Entry, ok: boolean) { return typeof e.value != 'undefined' && ok; } function run(entry: Entry) { return ready(entry, ok) && entry.value !== null; }",
		},
		{
			name: 'another case is checked',
			code: "function canDraw(shape: Shape, ok: boolean) { return shape.kind === 'circle' && ok; } function run(shape: Shape) { if (canDraw(shape, ok) && shape.kind === 'dot') use(shape); }",
		},
		{
			name: 'a static or computed member is not the one that is called',
			code: 'class A { static ready(e: Entry, ok: Ok) { return e.value !== null && ok; } [ready](e: Entry, ok: Ok) { return e.value !== null && ok; } run(entry: Entry) { if (this.ready(entry, ok)) entry.value!.a; } }',
		},
		{
			name: 'a method of another object',
			code: 'class A { ready(e: Entry) { return e.value !== null; } } class B { run(entry: Entry) { if (this.ready(entry)) entry.value!.a; } }',
		},
		{
			name: 'a nested function rebinds `this`',
			code: 'class A { ready() { return this.d !== null; } run() { return function () { if (this.ready()) this.d!.a; }; } }',
		},
		{
			name: 'a `this` parameter rebinds `this`',
			code: 'class A { ready() { return this.d !== null; } run(this: Other) { if (this.ready()) this.d!.a; } }',
		},
		{
			name: 'an accessor of a nested class has its own `this`',
			code: 'class A { ready() { return this.d !== null; } run() { return class { accessor v = () => { if (this.ready()) this.d!.a; }; }; } }',
		},
		{
			name: 'a spread hides the position of the argument',
			code: 'function ready(e: Entry, ok: boolean) { return e.value !== null && ok; } function run(entry: Entry, rest: Rest) { if (ready(...rest, entry)) entry.value!.a; }',
		},
		{
			name: 'a loop that ends when the condition holds',
			code: 'function ready(e: Entry, ok: boolean) { return e.value !== null && ok; } function run(entry: Entry) { while (!ready(entry, ok)) entry.value?.a; }',
		},
		{
			name: 'an operator that loses the outcome',
			code: 'function ready(e: Entry, ok: boolean) { return e.value !== null && ok; } function run(entry: Entry) { if (ready(entry, ok) || force) entry.value!.a; }',
		},
		{
			name: 'a reassigned result',
			code: 'function ready(e: Entry, ok: boolean) { return e.value !== null && ok; } function run(entry: Entry) { let r = ready(entry, ok); r = true; if (r) entry.value!.a; }',
		},
		{
			name: 'a written return type without a boolean',
			code: 'function ready(e: Entry): Ready { return e.value !== null; } function run(entry: Entry) { if (ready(entry)) entry.value!.a; }',
		},
		{
			name: 'the function reads a variable that it writes',
			code: 'function ready(e: Entry, ok: boolean) { let v = e; return e.value !== null && ok; } function run(entry: Entry) { if (ready(entry, ok)) entry.value!.a; }',
		},
		{
			name: 'the function returns an object',
			code: 'function label(e: Entry) { return e.value !== null && { ok }; } function run(entry: Entry) { if (label(entry)) entry.value!.a; }',
		},
		{
			name: 'a loop can change the value on each pass',
			code: 'class Conn { #socket: Socket | null = null; get open() { return this.#socket !== null; } async beat() { if (!this.open) return; while (true) { this.#socket?.ping(); await sleep(1000); } } async pump(s: S) { if (!this.open) return; for await (const m of s) this.#socket?.send(m); } }',
		},
		{
			name: 'a loop tests the case that it changes',
			code: "class Lexer { char = ''; #atSlash() { return this.char === '/'; } skip() { if (!this.#atSlash()) return; while (this.char === '/') this.advance(); } }",
		},
		{
			name: 'an alias keeps an older value',
			code: 'class Conn { #socket: Socket | null = null; get open() { return this.#socket !== null; } replace(next: Socket) { const previous = this.#socket; this.#socket = next; if (this.open) previous?.close(); } }',
		},
		{
			name: 'the holder is passed to a function that can change its case',
			code: "function atSlash(s: State): boolean { return s.char === '/'; } function skip(s: State) { if (!atSlash(s)) return; advance(s); if (s.char === '/') line(s); }",
		},
		{
			name: 'a transition between two values',
			code: 'export const hasOpened = (previous: Socket | null, next: Socket | null) => previous === null && next !== null;',
		},
		{
			name: 'a base class can require the boolean',
			code: 'export class Row extends Component { shouldUpdate(next: Props) { return next.item !== null && !this.locked; } }',
		},
		{
			name: 'a sibling reads the value that it just wrote',
			code: 'class Cache { #data: Data | null = null; #version = 0; isStale(v: number) { return this.#data !== null && this.#version !== v; } get(v: number) { if (this.#data !== null && this.#version !== v) { this.#data = load(v); use(this.#data); } } }',
		},
		{
			name: 'a sibling extends a lone check',
			code: 'class T { ready() { return this.d !== null; } use(ok: boolean) { if (this.d !== null && ok) go(this.d); } }',
		},
		{
			name: 'a sibling needs the opposite of the other condition',
			code: 'class T { ready(ok: boolean) { return this.d !== null && !ok; } use(ok: boolean) { if (this.d !== null && ok) go(this.d); } }',
		},
		{
			name: 'either exit can return `true`',
			code: 'function ready(e: Entry, ok: boolean) { if (e.value !== null) return true; return ok; } function run(x: Entry) { if (ready(x, ok)) x.value?.a; }',
		},
		{
			name: 'the function never returns `true`',
			code: 'function ready(e: Entry) { if (e.value === null) return false; return false; } function run(x: Entry) { if (ready(x)) x.value?.a; }',
		},
		{
			name: 'a parent of the value is replaced',
			code: 'class T { ready() { return this.a.b !== null; } run() { if (this.ready()) { this.a = next(); this.a.b?.c; } } }',
		},
		{
			name: 'an unrelated condition beside a case',
			code: "export function mixed({ kind }: Entry, ok: boolean) { return kind === 'a' && ok; }",
		},
		{
			name: 'the caller checks a case after an absence proof',
			code: "function ready(e: Entry, ok: boolean) { return e.value != null && ok; } function run(x: Entry) { return ready(x, ok) && x.value === 'a'; }",
		},
		{
			name: 'a replaced helper',
			code: 'let ready = (e: Entry, ok: boolean) => e.value !== null && ok; ready = other; function run(x: Entry) { if (ready(x, ok)) x.value?.a; }',
		},
		{
			name: 'the function checks no parameter',
			code: 'export function ready(ok: boolean) { const value = read(); return value !== null && ok; }',
		},
		{
			name: 'a nullish fallback can be another value',
			code: 'export function ready({ value }: Entry, a: boolean, b: boolean) { return value !== null && (a ?? b); }',
		},
		{
			name: '`for await` suspends before the check',
			code: 'class Conn { #socket: Socket | null = null; get open() { return this.#socket !== null; } async pump(xs: Xs) { if (!this.open) return; for await (const x of xs) use(x); this.#socket?.close(); } }',
		},
	],
	invalid: [
		{
			name: 'the caller awaits the object before the call',
			code: 'function ready(e: Entry, ok: boolean) { return e.value !== null && ok; } async function run() { const { entry } = await load(); if (!ready(entry, true)) return; entry.value!.a; }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'the caller awaits another argument before the call',
			code: 'function ready(e: Entry, ok: boolean) { return e.value !== null && ok; } async function run(entry: Entry) { const ok = await allowed(); if (!ready(entry, ok)) return; entry.value!.a; }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'the proven parameter is not the first one',
			code: 'function ready(ok: boolean, e: Entry) { return e.value !== null && ok; } function run(ok: boolean, x: Entry) { if (ready(ok, x)) x.value!.a; }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'one of two proven parameters',
			code: 'function both(a: X, b: X) { return a !== null && b !== null; } function run(p: X, q: X) { if (both(p, q)) p!.a; }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'an `if` guard prevents the inferred predicate',
			code: 'function ready(x: X) { if (x === null) return false; return true; } function run(p: X) { if (ready(p)) p!.a; }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'an asynchronous function has no predicate',
			code: 'async function ready(x: X) { return x !== null; } async function run(p: X) { if (await ready(p)) p!.a; }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'a call on another object keeps the case',
			code: "function can(s: S, ok: boolean) { return s.kind === 'a' && ok; } function run(s: S, l: L) { if (can(s, ok)) { l.info(); if (s.kind === 'a') go(s); } }",
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'a write to another variable keeps the value',
			code: 'function ready(e: Entry, ok: boolean) { return e.value !== null && ok; } function run(x: Entry) { let n = 0; if (ready(x, ok)) { n = 1; x.value!.a; } }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'a call and a check in the same pass of a loop',
			code: 'function ready(e: Entry, ok: boolean) { return e.value !== null && ok; } function run(xs: Entry[]) { for (const x of xs) { if (!ready(x, ok)) continue; x.value!.a; } }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'a boolean operand is read twice',
			code: 'export function ready({ value }: Entry, a: boolean, b: boolean) { return value !== null && (a || b) && (b || a); }',
			errors: [{ messageId: 'combined' }],
		},
		{
			name: 'a guard returns `true`',
			code: 'function ready(e: Entry) { if (e.value !== null) return true; return false; } function run(entry: Entry) { if (ready(entry)) entry.value!.a; }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'fallback in a loop',
			code: 'function ready(e: Entry, ok: boolean) { return e.value !== null && ok; } function run(entry: Entry) { while (ready(entry, ok)) use(entry.value ?? 1); }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'optional call',
			code: 'function ready(e: Entry, ok: boolean) { return e.run !== undefined && ok; } function run(entry: Entry) { if (ready(entry, ok)) entry.run?.(); }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: '`else` branch of a negated test',
			code: 'function ready(e: Entry, ok: boolean) { return e.value !== null && ok; } function run(entry: Entry) { if (!ready(entry, ok)) fail(); else entry.value!.a; }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'the value is checked before the next suspension',
			code: 'class Conn { #socket: Socket | null = null; get open() { return this.#socket !== null; } async close() { if (!this.open) return; await this.#socket!.close(); } }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'a method call keeps the narrowing of an absence check',
			code: 'class Conn { #socket: Socket | null = null; get open() { return this.#socket !== null; } close() { if (!this.open) return; this.log(); this.#socket!.close(); } }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'a `this` parameter takes no argument',
			code: 'class A { #ready(this: A, e: Entry, ok: boolean) { return e.value !== null && ok; } run(x: Entry, y: Entry) { if (this.#ready(x, y)) x.value!.a; } }',
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'quoted method name',
			code: "class A { 'ready'(e: Entry, ok: boolean) { return e.value !== null && ok && e.a; } run(x: Entry) { if (this.ready(x, ok)) x.value!.a; } }",
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'siblings spell the same absence check differently',
			code: "class A { ready({ s }: E) { return this.d !== undefined && s.has(this.d); } read({ s }: E) { if (typeof this.d === 'undefined' || !s.has(this.d)) return; use(this.d); } }",
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'both strict checks of one value with an unrelated condition',
			code: 'export function canUse({ value }: Entry, ok: boolean) { return value !== null && value !== undefined && ok; }',
			errors: [{ messageId: 'combined' }],
		},
		{
			name: 'default export',
			code: 'export default function canUse({ value }: Entry, ok: boolean) { return value !== null && ok; }',
			errors: [{ messageId: 'combined' }],
		},
		{
			name: 'public arrow function field',
			code: 'export class A { canUse = ({ value }: Entry, ok: boolean) => value !== null && ok; }',
			errors: [{ messageId: 'combined' }],
		},
		{
			name: 'unrelated condition in a public method',
			code: CAN_NOTIFY,
			errors: [
				{
					messageId: 'combined',
					data: { function: '`canNotify`', value: 'email' },
					line: 5,
				},
			],
		},
		{
			name: 'sibling method repeats the condition and reads the field',
			code: IS_LISTED,
			errors: [
				{
					messageId: 'repeated',
					data: { function: '`isListed`', value: 'this.id', line: '7' },
					line: 4,
				},
			],
		},
		{
			name: 'negated outcome',
			code: 'export const isBlocked = ({ email }: Entry, ok: boolean) => email === undefined || !ok;',
			errors: [{ messageId: 'combined' }],
		},
		{
			name: 'early `return false` guards',
			code: `export function canNotify(entry: Entry, ok: boolean) {
	if (entry.email === null) return false;
	if (!ok) { return false; }
	return true;
}`,
			errors: [{ messageId: 'combined', line: 2 }],
		},
		{
			name: 'destructured value in an exported function',
			code: 'function canNotify(entry: Entry, ok: boolean) { const { email } = entry; return email !== null && ok; } export { canNotify };',
			errors: [{ messageId: 'combined' }],
		},
		{
			name: 'non-null assertion in the guarded branch',
			code: `function ready(e: Entry, ok: boolean) { return e.value !== null && ok; }
function run(entry: Entry) { if (ready(entry, ok)) entry.value!.a; }`,
			errors: [
				{
					messageId: 'repeated',
					data: { function: '`ready`', value: 'e.value', line: '2' },
				},
			],
		},
		{
			name: 'impossible error after an exit',
			code: `const missing = ({ value }: Entry, ok: boolean) => value === null || !ok;
function run(entry: Entry) {
	if (missing(entry, ok)) return;
	if (entry.value === null) throw new Error('impossible');
	use(entry.value);
}`,
			errors: [{ messageId: 'repeated', line: 1 }],
		},
		{
			name: 'optional chain in a conditional through a stored result',
			code: `function ready(e: Entry, ok: boolean) { return e.value != null && ok; }
function run(entry: Entry) {
	const isReady = ready(entry, ok);
	return !isReady ? 0 : entry.value?.a;
}`,
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'caller destructures the value',
			code: `function ready(e: Entry, ok: boolean) { return e.value !== undefined && ok; }
function run(entry: Entry) { const { value } = entry; return ready(entry, ok) && (value ?? 1) > 0; }`,
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'awaited predicate',
			code: `async function ready(e: Entry) { return e.value !== null && (await e.check()); }
async function run(entry: Entry) { if (await ready(entry)) entry.value!.a; }`,
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'boolean annotation suppresses the inferred predicate',
			code: `function isPresent(x: string | null): boolean { return x !== null; } if (isPresent(name)) name!.trim();
declare const name: string | null;`,
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'discriminant checked again',
			code: `function canDraw(shape: Shape, ok: boolean) { return shape.kind === 'circle' && ok; }
function draw(shape: Shape) { if (!canDraw(shape, ok)) return; if (shape.kind !== 'circle') throw new Error(); arc(shape.radius); }`,
			errors: [
				{
					messageId: 'repeated',
					data: { function: '`canDraw`', value: 'shape.kind', line: '2' },
				},
			],
		},
		{
			name: '`typeof` member checked again',
			code: `function usable(x: string | number, ok: boolean) { return typeof x === 'string' && ok; }
function run(x: string | number) { if (usable(x, ok) && typeof x === 'string') x.trim(); }`,
			errors: [{ messageId: 'repeated' }],
		},
		{
			name: 'private method and getter on a private field',
			code: `class Task {
	#result: Result | null = null;
	get completed() { return this.#result !== null; }
	#open() { return this.#result === null; }
	a() { if (!this.completed) return; use(this.#result!); }
	b() { if (!this.#open()) use(this.#result?.x); }
}`,
			errors: [{ messageId: 'repeated' }, { messageId: 'repeated' }],
		},
	],
});

UNTYPED_RULE_TESTER.run('no-diluted-narrowing', eslintRule(NO_DILUTED_NARROWING), {
	valid: ['class A { has() { return this.x !== null; } run() { if (this.has()) use(this.x); } }'],
	invalid: [
		{ code: CAN_NOTIFY, errors: [{ messageId: 'combined' }] },
		{ code: IS_LISTED, errors: [{ messageId: 'repeated' }] },
	],
});
