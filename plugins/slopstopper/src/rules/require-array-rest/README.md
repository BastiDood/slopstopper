# `slopstopper/require-array-rest`

Capture the remainder of an ordinary array when destructuring it. For example, `const [first] = items` silently discards any extra elements. If exactly one defined value is required, check both conditions.

```ts
const [first, ...rest] = items;
if (typeof first === 'undefined' || rest.length !== 0) {
	throw new Error('Expected exactly one defined item');
}
```

Patterns such as `[a, b, ...tail]` and `[a, , ...tail]` can consume the tail directly. The rule checks for a rest element. It cannot infer an expected count or prove that a guard enforces it.

Direct declarations, assignments, parameters and loop bindings are checked when the source is known to be an array. Typed ESLint can resolve more sources than syntax-only linting. Known tuples, empty patterns and nested patterns are outside this check. TypeScript handles potentially missing elements.

There is no automatic fix. Capturing the remainder consumes the iterator and allocates a new array. Prefer iteration when only a prefix is needed.
