# `slopstopper/no-empty-iteration-fallback`

Reports `?? []` at an iteration source and empty arrays returned by a `.flatMap` callback to discard elements.

## Loops and Array Methods

The rule checks `for (const item of items)` and `for await (const item of items)` loop inputs and receivers of callback-taking array methods such as `.forEach`, `.map`, and `.filter`. It sees through TypeScript assertions and follows single-use local `const` aliases in JavaScript and TypeScript files.

Evaluate the nullable expression once and use an explicit `if` guard. If the operation produces a result, specify what the result should be in the absent branch.

### Incorrect

```ts
for (const item of getItems() ?? []) use(item);
const entries = items ?? [];
const labels = entries.map(label);
```

### Correct

```ts
const source = getItems();
if (typeof source !== 'undefined' && source !== null) {
	for (const item of source) use(item);
}

const labels = typeof items === 'undefined' || items === null ? [] : items.map(label);
```

## `FlatMap` Returns

Returning `[]` allocates a temporary array for each discarded element. Returning a singleton array also allocates one for each match. Use `.reduce` with one result array and an explicit `if` to decide when to push. The rule checks inline callbacks, including ternaries, logical fallbacks, early returns, and single-use local aliases. Returning existing arrays for flattening is fine.

### Incorrect

```ts
const emails = users.flatMap(user => (user.active ? [user.email] : []));
const summaries = runs.flatMap(({ baseline }) => baseline?.summary ?? []);
```

### Correct

```ts
const summaries = runs.reduce<Summary[]>((found, { baseline }) => {
	if (typeof baseline === 'undefined') return found;
	for (const summary of baseline.summary) found.push(summary);
	return found;
}, []);

const emails = users.reduce<string[]>((found, user) => {
	if (user.active) found.push(user.email);
	return found;
}, []);
```

## No Autofix

The rule reports without a rewrite. Choose a presence check that matches the type of the value and preserves when the expression evaluates.

## Limitations

- The rule skips `|| []` at iteration sources. Use an explicit guard before iterating.
- Spreads, ternaries at iteration sources, shared defaults, and fallbacks nested inside returned arrays are outside this rule's scope.
- A callback passed by reference, as in `xs.flatMap(itemsOf)`, is outside this rule's scope.
