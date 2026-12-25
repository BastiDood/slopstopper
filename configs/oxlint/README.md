# `@bastidood/oxlint-config`

Strict, type-aware Oxlint configuration for TypeScript projects.

## Installation

```sh
pnpm add --save-dev @bastidood/oxlint-config @bastidood/eslint-plugin-slopstopper oxlint oxlint-plugin-eslint tsrs
```

## Configuration

```ts
// oxlint.config.ts
import { compose } from '@bastidood/oxlint-config';
import { CORE } from '@bastidood/oxlint-config/core';
import { defineConfig } from 'oxlint';

export default defineConfig({
	extends: [compose(CORE)],
	env: { node: true },
});
```

Combine entry points with `compose`, not `extends`, so that `no-restricted-*` lists are concatenated instead of replaced. `CORE` turns on type-aware linting and fails on warnings.

## Custom Restrictions

Pass another entry to `compose` to keep the preset's restrictions. Setting the rule options directly can replace the inherited list, including the check for embedded assignments.

```ts
const config = compose(CORE, {
	config: {},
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

Use `extends: [config]` in the configuration above. Equal file lists combine across entries. Put broad extension patterns before narrower ones. Here a test file inherits all three restrictions. For other overlapping globs, such as a directory and an unrelated filename pattern, give the intersection its own final scope with both sets of restrictions. Each host uses the last matching options for a rule.

The assignment check permits standalone writes and direct initialization or updates in a classic `for` loop. Split `(pending ??= []).push(task)` into `pending ??= [];` and `pending.push(task);` in the same branch.

## Entry Points

| Entry point                                     | Contents                                                                                                                                                                                                                                        |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@bastidood/oxlint-config`                      | `compose`                                                                                                                                                                                                                                       |
| `@bastidood/oxlint-config/core`                 | ESLint core, `import`, `jsdoc`, `oxc`, `promise`, `typescript`, and `unicorn` rules                                                                                                                                                             |
| `@bastidood/oxlint-config/node`                 | Node.js rules                                                                                                                                                                                                                                   |
| `@bastidood/oxlint-config/react`                | React rules; bans effect hooks and class names assembled from parts; checks `cn` conditions                                                                                                                                                     |
| `@bastidood/oxlint-config/react/compiler`       | Turns off memoization rules made obsolete by the React Compiler; compose after `REACT`                                                                                                                                                          |
| `@bastidood/oxlint-config/react/tanstack/table` | Reserved for React Table rules; compose with `TANSTACK_TABLE`                                                                                                                                                                                   |
| `@bastidood/oxlint-config/jsx-a11y`             | JSX accessibility rules                                                                                                                                                                                                                         |
| `@bastidood/oxlint-config/tanstack/query`       | Enables the slopstopper TanStack Query rules: `prefer-query-key-context`, `no-defaulted-query-key`, `no-standalone-mutate-async`, and `no-mutate-callback-cache-update`                                                                         |
| `@bastidood/oxlint-config/tanstack/table`       | Enables the slopstopper TanStack Table rules: `prefer-table-atoms`, `require-table-state-pairs`, `no-render-scoped-table-schema`, and `require-exclusive-indeterminate`; bans `stockFeatures` and reading column templates outside `FlexRender` |
| `@bastidood/oxlint-config/next`                 | Next.js rules                                                                                                                                                                                                                                   |
| `@bastidood/oxlint-config/solid`                | Requires `<For>` and `<Show>` in JSX; bans class names assembled from parts; checks `cn` conditions                                                                                                                                             |
| `@bastidood/oxlint-config/valibot`              | Enables the slopstopper Valibot rule `prefer-discriminated-union`; bans `check`, `partialCheck`, and `rawCheck`                                                                                                                                 |
| `@bastidood/oxlint-config/vitest`               | Vitest rules                                                                                                                                                                                                                                    |
| `@bastidood/oxlint-config/zod`                  | Enables the slopstopper Zod rule `prefer-discriminated-union`; bans `refine` and `superRefine`                                                                                                                                                  |

## Limitations

- JavaScript-only projects are not supported.
- Rules are not configurable. Supply only project-specific settings: environments, globals, ignore patterns, and overrides.
- TypeScript configuration files require Node.js 22.18 or later.
- Svelte and Astro files are not linted. Use `@bastidood/eslint-config` for those.
