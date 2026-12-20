# `prefer-caller-guard`

Check for a sentinel before calling a helper that would do nothing with it. A sentinel is a value that signals the absence of usable input. For example, [`findIndex`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/findIndex) returns `-1` when there is no match. Index zero is a valid match, so keep the exact test.

## Incorrect

```ts
select(rows.findIndex(matches));

function select(index: number) {
	if (index === -1) return;
	list.focus(index);
}

onSelectionChange(showSelection);

function showSelection(item: Item | null) {
	if (item !== null) preview(item);
}
```

## Correct

```ts
const index = rows.findIndex(matches);
if (index !== -1) list.focus(index);

onSelectionChange(item => {
	if (item !== null) preview(item);
});
```

When a helper still owns useful work, keep it and narrow its parameter. When an API supplies the sentinel, check it in the inline callback.

```ts
const result = read();
if (result !== MISSING) publish(result);

function publish(result: Result) {
	cache.set(result.id, result);
	notify(result);
}
```

## Scope

The rule checks function declarations, variable initializers, and ordinary methods and fields. It reports a leading guard that returns without a value, an `if` that encloses all the work, and discarded short-circuit or conditional expressions with a no-op path. It follows negation and combinations such as `value === null || value === ''`.

- Direct checks include truthiness, `null`, `undefined`, `void 0`, `typeof value === 'undefined'`, scalar literals, and constants such as enum members. A local `const` initialized with `Symbol()`, `{}`, or `[]` can mark absence by identity. With TypeScript information, a single literal type can also identify a constant.
- Numeric checks include comparisons against zero or `-1` for misses, infinite values, `Number.isFinite`, `Number.isNaN`, `Object.is(value, NaN)`, and self-comparisons. An out-of-range string index, for example, gives [an empty string with `charAt`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/charAt) and [`NaN` with `charCodeAt`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/charCodeAt).
- Empty inputs include zero `length` or `size`. Other property checks, arbitrary predicates, and comparisons between inputs can encode business rules.

The rule skips inline callbacks, generators, destructured parameters, computed defaults, functions that throw or return a result, and branches that do work on both paths. It checks the helper definition. It cannot tell whether every caller can name a private sentinel or whether a public contract requires a no-op. Keep the check and suppress the diagnostic in those cases.

There is no automatic fix. Moving a guard can change argument evaluation, callback contracts, and which callers must narrow a value. Evaluate inputs once and preserve any side effects.
