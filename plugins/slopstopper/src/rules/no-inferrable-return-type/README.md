# `slopstopper/no-inferrable-return-type`

Flags explicit return types for review when a function has at most one value return. An expression-bodied arrow counts as one. This is a syntax heuristic. It cannot prove that removing the annotation preserves the inferred type or the emitted declaration.

The rule allows these annotations:

- `never` on a function whose own body has no `return`, so `tsc` verifies that the function cannot complete.
- A function with two or more value-returning `return` statements, where the annotation constrains the union.
- A recursive function, by its own name, the variable it initializes, or `this.<method>` through any static key (`m`, `'m'`, `['m']`, `#m`), which `tsc` cannot infer.
- A type predicate or `asserts` signature, which `no-type-predicates` reports instead.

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

A `satisfies` check alone does not ensure the emitted declaration uses that name. When callers rely on a factory's literal fields or concrete methods, keep the factory result inferred and consider naming only the nested value that needs a stable contract. Check the emitted declarations and consumer types before accepting a suggestion.

## Autofix

Removal is a manual suggestion only. It removes the annotation and the whitespace before its colon. The rule withholds the suggestion if the edit would delete a comment.

## Type Information

With typescript-eslint type information, the rule resolves dynamic computed keys for recursion, such as `[KEY]` with `const KEY = 'walk'`, so a method that calls itself through `this.walk()` keeps its annotation.

## Limitations

- Without type information, a method with a dynamic computed key (such as `[KEY]`) is not matched against `this.<method>` calls, so its annotation is reported even when it recurses.
- A bare `return` does not count as a value-returning branch. Returns inside nested functions do not count toward the outer function.
- Only `this` inside the method itself or arrow functions within it counts for recursion. A nested `function` rebinds `this`.
- Overload signatures and `declare` functions have no body and are not checked.
