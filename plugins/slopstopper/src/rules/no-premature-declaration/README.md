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

A substantially separated named call gets a separate diagnostic. Inspect the call for validation, effects, or timing requirements that belong at the original site, including on early-exit paths. If the call has separate responsibilities, consider doing the required work there and computing the value beside its consumer. Suppress the diagnostic when the original order is required.

Editor suggestions move the whole declaration within its statement list. Review their effect on the initializer's evaluation order and on paths that may exit before it runs. When comments or syntax make a text edit ambiguous, the diagnostic describes how to make the change manually.
