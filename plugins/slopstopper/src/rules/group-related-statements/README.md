# `slopstopper/group-related-statements`

Keep a value with the work that establishes, checks, or consumes it. Start a new Paragraph when that operation is complete. A Paragraph is a consecutive group of statements separated from surrounding work by a blank line.

## Examples

Incorrect

```ts
function send(request) {
	const id = request.id;

	const user = lookup(id);

	if (!user) return;
	const address = user.email;

	return deliver(address);
}
```

Correct

```ts
function send(request) {
	const id = request.id;
	const user = lookup(id);
	if (!user) return;

	const address = user.email;
	return deliver(address);
}
```

A check belongs with the value that controls it. A reference only in the body of a branch has a different role. A write can finish building the preceding result.

```ts
function collect(rows, debug) {
	const results: string[] = [];
	for (const row of rows) results.push(row.name);

	const count = results.length;

	if (debug) log(count);
}
```

## Autofix

The rule edits blank lines between siblings in blocks, static blocks, and individual switch cases. It keeps compact derivations and inputs of a common operation together. It also recognizes conditions, loop headers, assignments, selected collection mutations, calls, and exits. It separates new declarations after control flow and independent controls after local setup.

An edit preserves the line ending and indentation. The rule can insert a blank line before a leading comment. It leaves spacing after a trailing comment alone because that comment may govern the next line. It also skips same-line statements, ambiguous comment boundaries, and uncertain relationships. It preserves breaks after multiline producers and before substantial multiline calculations and results.

## Limitations

Only local `const` and `let` declarations in the same statement list supply dependencies. The rule ignores type references and treats references in nested functions as captures. It recognizes common collection writes such as `push`, `add`, and `set` by their spelling. It does not infer arbitrary method effects or move statements.
