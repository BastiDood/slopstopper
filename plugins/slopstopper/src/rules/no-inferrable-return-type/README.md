# `slopstopper/no-inferrable-return-type`

Flags explicit return types for review when a function has at most one value return, or when every branch visibly returns the same primitive kind. A primitive literal or a binding with a matching primitive annotation supplies that evidence. Async functions can return those same primitives through `Promise`. An expression-bodied arrow counts as one value return.

The rule allows these annotations:

- `never` on a function whose own body has no `return`, so `tsc` verifies that the function cannot complete.
- A function with several value returns when the rule cannot prove they all return the same primitive. A bare return or a possible fallthrough also keeps the annotation in this case.
- A non-async function with a written union of promise and synchronous results. The annotation preserves the distinction between the two completion modes when used with `promise-function-async`.
- An explicit literal result or a returned object, array, or callback that could use the annotation for contextual typing.
- A function or class method that implements overload signatures.
- A recursive function, by its own name, the variable it initializes, or `this.<method>` through any static key (`m`, `'m'`, `['m']`, `#m`), which `tsc` cannot infer.
- A type predicate or `asserts` signature, which `no-type-predicates` reports instead.
- An explicit result that hands callers `unknown`, which `no-unknown-returns` reports.

## Examples

Incorrect:

```ts
export const pass = (report: ReportDocument): ReportDocument => report;
export const count = async (): Promise<number> => 1;
function f(): number {
	return 1;
}
const g = (): never => fail();
class A {
	m(): number {
		return this.n();
	}
}
```

Correct:

```ts
function f() {
	return 1;
}
function fail(): never {
	throw new Error();
}
function pick(x: boolean): number | string {
	if (x) return 1;
	return 'a';
}
function load(empty: boolean, finish: () => Promise<void>): Promise<void> | undefined {
	if (empty) return;
	return finish();
}
function fact(n: number): number {
	return n <= 1 ? 1 : n * fact(n - 1);
}
declare function h(): number;
```

## Public Declarations

The rule also checks exports. If inference expands a schema into a large declaration or exposes implementation details, keep the named contract and explain the exception in a local suppression.

```ts
// oxlint-disable-next-line slopstopper/no-inferrable-return-type -- Keep ReportDocument in the declaration instead of expanding the schema.
export async function readReport(): Promise<ReportDocument> {
	return schema.parse(await read());
}
```

Check the emitted declarations and consumer types before accepting a suggestion. For example, a function annotated as `number` that returns `1`, `2`, or `3` on different paths can infer `1 | 2 | 3`. Keep the annotation if the public API promises a broad `number` result.

## Autofix

Removal is a manual suggestion only. It removes the annotation and the whitespace before its colon. The rule withholds the suggestion if the edit would delete a comment.

## Type Information

With typescript-eslint type information, the rule resolves dynamic computed keys for recursion, such as `[KEY]` with `const KEY = 'walk'`, so a method that calls itself through `this.walk()` keeps its annotation.

## Limitations

- Without type information, a method with a dynamic computed key (such as `[KEY]`) is not matched against `this.<method>` calls, so its annotation is reported even when it recurses.
- Returns inside nested functions do not count toward the outer function.
- Only `this` inside the method itself or arrow functions within it counts for recursion. A nested `function` rebinds `this`.
- Overload signatures and `declare` functions have no body and are not checked.
