# `slopstopper/prefer-scalar-constants`

Declare each fixed value as its own constant. An object that only groups constants allocates memory and adds a level of access without a purpose. Keep an object only when code uses it as a whole.

## Examples

Incorrect:

```ts
const DOT = { filled: '*', empty: '-' } as const;

function draw(done: boolean) {
	return done ? DOT.filled : DOT.empty;
}
```

Correct:

```ts
const DOT_FILLED = '*';
const DOT_EMPTY = '-';

function draw(done: boolean) {
	return done ? DOT_FILLED : DOT_EMPTY;
}
```

The rule checks each top-level `const` object whose fields are all scalar constants: literals, arithmetic on literals, or symbols. It reports the object when the file only reads known fields from it.

Code uses the object as a whole when it passes, spreads, destructures, or enumerates it, looks up a field with a computed key, or refers to its type. The rule then reports nothing. It also skips an object that the file changes.

## Rewrites

- **Private objects:** the autofix declares the constants and replaces every read.
- **Exported objects:** the rewrite is only a suggestion because other modules can import the object. Suppress the diagnostic only if an importer uses the object as a whole.

The rule reports without a rewrite when splitting would drop a comment or a type check such as `satisfies`, or when a new name is taken.
