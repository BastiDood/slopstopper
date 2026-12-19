# `slopstopper/no-premature-declaration`

Declare a local value with the work that first uses it. Readers can see the value's purpose where it is introduced, and work on an early exit can stay separate from work on the continuing path.

## Example

Before applying the suggestion

```ts
function collect(records: readonly Entry[]) {
	const selected: Entry[] = [];
	if (records.length === 0) return [];
	const seen = new Set<string>();
	for (const record of records) {
		if (seen.has(record.name)) continue;
		seen.add(record.name);
		selected.push(record);
	}
	return selected;
}
```

After applying the suggestion

```ts
function collect(records: readonly Entry[]) {
	if (records.length === 0) return [];

	const selected: Entry[] = [];
	const seen = new Set<string>();
	for (const record of records) {
		if (seen.has(record.name)) continue;
		seen.add(record.name);
		selected.push(record);
	}
	return selected;
}
```

The rule reports single local `const` declarations when enough unrelated work separates them from the beginning of the work that consumes them. It keeps setup for a common consumer together, including setup used inside a loop. It skips known snapshots, resource acquisitions, asynchronous work, and variables captured by nested functions or used outside their statement list.

When a named call is far from its first use, the rule reports it without offering an editor move. Keep the call in place if it must validate input or fail before other work begins. For example, moving a parser past an early return can let invalid input go unchecked.

The rule also withholds the move when the scope references `eval`, an input is declared later, or a non-strict function parameter could change through `arguments`. If intervening code references an input, moving the declaration could change the inferred type. For example, moving `const values = [value]` past a guard that excludes strings can narrow the array from `(string | number)[]` to `number[]`.

Editor suggestions move the whole declaration within its statement list. Review the effect on paths that may exit before initialization. The rule never moves declarations automatically.
