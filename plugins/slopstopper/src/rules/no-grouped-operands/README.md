# `slopstopper/no-grouped-operands`

Name the result of a fallback or choice before comparing it, doing arithmetic with it, calling it or reading a member. This applies to `??`, `||`, `&&` and ternaries when grouped as operands. This includes mixing `??` with `&&` or `||`, as in `(input ?? fallback) || other`, and using a grouped fallback as a ternary test.

```ts
const count = input ?? defaultCount;
const exceedsLimit = count > limit;

const registry = shared ? globalRegistry : localRegistry;
registry.get(key);
```

Keep the binding on the same execution path. Removing the parentheses from `(input ?? defaultCount) > limit` would change its meaning. The rule leaves arithmetic grouping, mixed boolean conditions and ordinary arguments alone. When enabled, `no-empty-iteration-fallback` and `no-non-boolean-logical` take precedence on expressions they report.

Report grouping parentheses directly around `await`, `yield` and `yield*`. For example, replace `(yield request).value` with `const response = yield request;` followed by `response.value`. Keep the binding in the same branch to preserve evaluation order.

Ordinary argument and condition delimiters such as `consume(await read())` and `if (await ready())` are allowed. For `(await request).method()`, bind the receiver first and call the method on that binding to preserve `this`.

The autofix rewrites `const name = (await load()).name` to `const { name } = await load()`. Static indices use object patterns such as `{ 0: first }` to preserve property access even on non-iterable values. Calls, optional reads, dynamic keys, annotated bindings, resource declarations and edits that would discard comments require manual review.

CORE sets `preferDestructuring` to `true` so the native rule handles same-name dotted declarations. The grouping rule removes redundant parentheses left around an initializer. Standalone use handles those declarations directly. In Oxlint, run the formatter after fixing or run a second fix pass to remove parentheses left by native destructuring. Native array destructuring may also report a numeric read before the grouping fix runs.
