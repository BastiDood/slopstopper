# `slopstopper/prefer-hoisted-regex`

Move a stateless regex literal to a top-level constant when a function, loop or instance field would create a new regex object each time it runs.

```ts
const SUFFIX_GLOB_REGEX = /^\*\*\/\*\.[\w.-]+$/u;

function isSuffixGlob(pattern: string) {
	return SUFFIX_GLOB_REGEX.test(pattern);
}
```

The rule skips global (`g`) and sticky (`y`) patterns because matching can change their `lastIndex`. It also skips one-time expressions such as a top-level loop initializer or a static field on a top-level class. The preset's `prefer-regex-literals` handles static constructors.

There is no automatic fix. If a caller needs a fresh object for mutation or identity, suppress the diagnostic locally and explain why.
