# `@bastidood/eslint-config`

ESLint port of `@bastidood/oxlint-config` for projects that Oxlint cannot lint, such as Svelte and Astro.

## Installation

```sh
pnpm add --save-dev @bastidood/eslint-config eslint typescript
```

## Configuration

```ts
// eslint.config.ts
import { compose } from '@bastidood/eslint-config';
import { CORE } from '@bastidood/eslint-config/core';
import { defineConfig } from 'eslint/config';

export default defineConfig({
	files: ['**/*.{js,cjs,mjs,jsx,ts,cts,mts,tsx}'],
	extends: compose(CORE),
});
```

List `CORE` first in `compose()` and include other presets that apply to the same files in that call. This combines their `no-restricted-*` lists.

If you also lint Astro, add `ignores: ['**/*.astro/**']` to this block to exclude Astro's virtual scripts. Import `ASTRO` from `@bastidood/eslint-config-astro` and add a separate block with `files: ['**/*.astro', '**/*.astro/*.{js,ts}']` and `extends: compose(ASTRO)`.

## Custom Restrictions

Pass another entry to `compose` to keep the preset's restrictions. Setting the rule options directly can replace the inherited list, including the check for embedded assignments.

```ts
const config = compose(CORE, {
	restrictions: {
		syntax: [{ selector: 'ForInStatement', message: 'Iterate over own keys.' }],
	},
	scopedRestrictions: [
		{
			files: ['**/*.ts'],
			restrictions: {
				syntax: [{ selector: 'TSModuleDeclaration', message: 'Use module exports.' }],
			},
		},
		{
			files: ['**/*.test.ts'],
			restrictions: {
				syntax: [{ selector: 'ThisExpression', message: 'Use the test context argument.' }],
			},
		},
	],
});
```

Use `extends: config` in the configuration above. Equal file lists combine across entries. Put broad extension patterns before narrower ones. Here a test file inherits all three restrictions. For other overlapping globs, such as a directory and an unrelated filename pattern, give the intersection its own final scope with both sets of restrictions. Each host uses the last matching options for a rule.

The assignment check permits standalone writes and direct initialization or updates in a classic `for` loop. Split `(pending ??= []).push(task)` into `pending ??= [];` and `pending.push(task);` in the same branch.

## Experimental Type Checking With tsrs

For JavaScript and TypeScript projects, install `tsrs` alongside TypeScript 6.0. The parser still loads the TypeScript 6.0 API when it uses the native backend.

```sh
pnpm add --save-dev tsrs@^7.1.0 typescript@~6.0.0
```

Import `TSRS` from `@bastidood/eslint-config/tsrs` and change the example above to `extends: compose(CORE, TSRS)`. Remove `TSRS` to return to the classic project service.

`TSRS` leaves external code disabled. To run `contentMappers` declared in `tsconfig.json`, import `TSRS_WITH_EXTERNAL_CODE` from the same module and use `extends: compose(CORE, TSRS_WITH_EXTERNAL_CODE)`. Enable it only when you trust the project configuration and the packages it runs. Check [the upstream source position issue](https://github.com/typescript-eslint/typescript-eslint/issues/13375) before using `--fix` on mapped files.

Keep the classic service for configurations that use `extraFileExtensions` (including `SVELTE` and `ASTRO`), `project`, or `allowDefaultProject`. The native backend rejects those options.

## Entry Points

| Entry point                               | Contents                                                                                                                                                                                                                                        |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@bastidood/eslint-config`                | `compose`                                                                                                                                                                                                                                       |
| `@bastidood/eslint-config/core`           | ESLint core, `import`, `jsdoc`, `promise`, `@typescript-eslint`, and `unicorn` rules                                                                                                                                                            |
| `@bastidood/eslint-config/node`           | Node.js rules                                                                                                                                                                                                                                   |
| `@bastidood/eslint-config/tsrs`           | Experimental tsrs backend for type-aware rules                                                                                                                                                                                                  |
| `@bastidood/eslint-config/valibot`        | Enables the slopstopper Valibot rule `prefer-discriminated-union`; bans `check`, `partialCheck`, and `rawCheck`                                                                                                                                 |
| `@bastidood/eslint-config/vitest`         | Vitest rules                                                                                                                                                                                                                                    |
| `@bastidood/eslint-config/zod`            | Enables the slopstopper Zod rule `prefer-discriminated-union`; bans `refine` and `superRefine`                                                                                                                                                  |
| `@bastidood/eslint-config/tanstack/query` | Enables the slopstopper TanStack Query rules: `prefer-query-key-context`, `no-defaulted-query-key`, `no-standalone-mutate-async`, and `no-mutate-callback-cache-update`                                                                         |
| `@bastidood/eslint-config/tanstack/table` | Enables the slopstopper TanStack Table rules: `prefer-table-atoms`, `require-table-state-pairs`, `no-render-scoped-table-schema`, and `require-exclusive-indeterminate`; bans `stockFeatures` and reading column templates outside `FlexRender` |

## Limitations

- Prefer `@bastidood/oxlint-config` wherever Oxlint can run.
- Rules are not configurable. Supply only project-specific settings, such as `files` and globals.
- `typescript-eslint` supports TypeScript up to 6.0. On TypeScript 7, alias `typescript` to `@typescript/typescript6`.
- Requires ESLint 10.
- Run ESLint from the directory that contains `tsconfig.json` or a parent directory. Type-aware rules search for `tsconfig.json` only up to the working directory.
