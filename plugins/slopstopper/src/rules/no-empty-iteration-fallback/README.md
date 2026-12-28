# `slopstopper/no-empty-iteration-fallback`

Reports empty fallbacks in loops, array methods and array destructuring and empty arrays returned by a `.flatMap` callback to discard elements.

## Loops and Array Methods

The rule checks `for (const item of items)` and `for await (const item of items)` inputs, receivers of callback-taking methods such as `.map` and iterator methods such as `.entries()`, and array patterns in declarations, assignments and defaults. It recognizes `?? []`, `|| []` and either branch of a conditional, including nested choices, TypeScript assertions and single-use local `const` aliases.

Guard the value that can be missing. For `result?.items ?? []` with required `items`, check `result`. If `items` is independently optional, check it too. Preserve short-circuit evaluation of keys and arguments. When the guard would enclose a helper's entire body, consider checking the input at its caller.

Evaluate the nullable expression once and use an explicit `if` guard. If the operation produces a result, specify what the result should be in the absent branch.

### Incorrect

```ts
for (const item of getItems() ?? []) use(item);
const [head, ...tail] = result?.items ?? [];
const entries = items ?? [];
const labels = entries.map(label);
```

### Correct

```ts
const source = getItems();
if (typeof source !== 'undefined' && source !== null) {
	for (const item of source) use(item);
}

if (typeof result !== 'undefined') {
	const [head, ...tail] = result.items;
	use(head, tail);
}

const labels = typeof items === 'undefined' || items === null ? [] : items.map(label);
```

## Template Loops

The Solid and Svelte entries enable `slopstopper/no-optional-template-iteration`. Both frameworks can silently render a missing collection as empty. The rule also checks optional chains without an explicit fallback. Typed ESLint can identify a nullable collection from its type. Oxlint plugins rely on syntax. The Solid entry recognizes `For` and `Index` imports from `solid-js`, including aliases and namespace imports, and unbound canonical names. Svelte each blocks can also read a single-use `$derived` binding.

For `result()?.items ?? []` in Solid, the `keyed` form passes the narrowed object to the callback and remounts the list when its identity changes. Use the default accessor form when the list must stay mounted.

```tsx
<Show when={result()} keyed>
	{({ items }) => <For each={items}>{item => <Row item={item} />}</For>}
</Show>
```

For `result?.items ?? []` in Svelte, guard the block and keep its key.

```svelte
{#if typeof result !== 'undefined'}
	{#each result.items as item (item.id)}
		<Row {item} />
	{/each}
{/if}
```

An outer guard skips the inner `fallback` or `{:else}` when the input is missing. Provide an outer fallback too if that state should show the same content.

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

Typed ESLint can suggest a guard for a standalone synchronous loop over a local identifier with a nullable union type. Review it before applying. Other cases require choosing an absent branch, preserving evaluation order or keeping bindings in scope.

## Limitations

- Spreads, shared defaults, and fallbacks nested inside returned arrays are outside this rule's scope.
- A callback passed by reference, as in `xs.flatMap(itemsOf)`, is outside this rule's scope.
