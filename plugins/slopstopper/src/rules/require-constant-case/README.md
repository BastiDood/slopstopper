# `slopstopper/require-constant-case`

Name a module constant in `SCREAMING_CASE` when the source alone fixes its value. Readers can then tell a constant from a value that the program computes.

## Examples

Incorrect:

```ts
const maxAttempts = 3;
const dayMs = 24 * 60 * 60_000;
```

Correct:

```ts
const MAX_ATTEMPTS = 3;
const DAY_MS = 24 * 60 * 60_000;
```

## What Counts as a Constant

The rule checks each `const` at the top level of a module. Its value must be one of these:

- A string, number, `bigint`, boolean, or `null` literal.
- A template literal without expressions.
- A regular expression literal.
- Arithmetic on the values above.
- `Symbol(...)` or `Symbol.for(...)`.
- An object or array literal that holds only values from this list.

Functions, class instances, and other call results do not count. Neither does a value that reads another binding.

The rule skips exports because a framework can require their names, as in `export const prerender = true`. It also skips the `<script>` of a Svelte component.

## Autofix

The fix renames the constant and every reference. The rule reports without a fix when the new name is taken, a JSDoc comment with a tag mentions the constant, or the file calls `eval`.
