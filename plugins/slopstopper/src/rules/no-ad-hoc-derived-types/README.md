# `slopstopper/no-ad-hoc-derived-types`

Keep types derived from a value in a contiguous block of named aliases immediately before the declaration that owns the value. Let TypeScript infer ordinary call results. Export a named type when a caller needs to refer to it.

## Local Declarations

Put the alias block immediately before the declaration or its first overload, in the same module or block. Comments, including documentation, and blank lines can appear within these blocks. A function parameter is inside the function signature, even when the function and the value are both at module level. Use the alias in the signature.

```ts
type Options = typeof options;
const options = { retries: 3 };

function run(input: Options) {
	return input.retries;
}
```

```ts
export type LoadArgs = Parameters<typeof load>;
export type Summary = Awaited<ReturnType<typeof load>>;
export async function load(id: string) {
	return { id, count: 1 };
}

export type Request = z.infer<typeof Request>;
export const Request = z.object({ id: z.string() });
```

The rule follows `typeof` queries through type alias expressions, including `keyof`, indexed access, tuples, mapped types, conditionals, and utility wrappers. For `typeof api.read`, the owner is the binding for `api`. When a type depends on values from different declarations, name each derived type beside its value and combine those names.

Use named types everywhere else, including annotations, generic arguments and constraints, interface heritage clauses, and assertions. This also applies to members inside an object type alias. For parameters and other values without a standalone declaration, use a named contract or let TypeScript infer the type. Runtime checks such as `typeof value === 'string'` are unaffected.

```ts
export type ConfigurationInput = z.input<typeof Configuration>;
export type Configuration = z.infer<typeof Configuration>;
export const Configuration = z.object({ model: z.string() });

export interface ClaudeOptions extends ConfigurationInput {
	id: string;
}
```

For callable extractions, use the same placement for `Parameters<typeof load>[0]`. For `ReturnType<Read>`, put the result alias before the callable type alias or interface. A generic alias can use `ReturnType` with its own type parameter.

## Imported Values and Platform APIs

When deriving a type from a value in another module, import the type that module provides. If you own the module, declare and export the alias immediately before the value. The same guidance applies to qualified and renamed imports and queries such as `typeof import('./reports').load`.

```ts
import type { Summary } from './reports';

export function render(summary: Summary) {
	return summary.count;
}
```

The rule checks every import, including workspace packages. Suppress a diagnostic only when a third-party library provides no suitable named type. Place the suppression immediately above the reported query and explain why.

```ts
import { createClient } from 'example-client';

// oxlint-disable-next-line slopstopper/no-ad-hoc-derived-types -- The library exports no type for this factory result.
type Client = ReturnType<typeof createClient>;
```

Use `eslint-disable-next-line` with the same rule ID and explanation in ESLint.

## No Autofix

Moving an alias can change its scope or public API. Naming or exporting the type requires the author's judgment.
