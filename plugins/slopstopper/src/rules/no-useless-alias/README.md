# `slopstopper/no-useless-alias`

Use a stable local name directly. For example, replace `const result = value; return result;` with `return value;`.

The rule checks unannotated `const` bindings initialized by a single identifier. Each read must resolve to the same source binding after substitution. An inner scope that shadows the source can make the alias necessary.

Keep a snapshot when the source changes.

```ts
const previous = current;
current = next;
compare(previous, current);
```

A write anywhere to the source exempts the alias. Imports can change in their exporting module. Globals, `var` sources, exported aliases, explicit type annotations and type queries are also outside this check. Property reads and calls can capture a value at a particular time.

Reports have no automatic fix. Preserve property names when removing shorthand aliases. For example, `const result = value; return { result };` becomes `return { result: value };`.
