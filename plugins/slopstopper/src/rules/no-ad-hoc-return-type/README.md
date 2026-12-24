# `slopstopper/no-ad-hoc-return-type`

Keep types derived from a value in a contiguous block of named aliases immediately before the declaration that owns the value. Let TypeScript infer ordinary call results. Export a named type when a caller needs to refer to it.

## Local Declarations

Put the alias block immediately before the declaration or its first overload. Comments, including documentation, and blank lines can appear within these blocks.

```ts
export type LoadArgs = Parameters<typeof load>;
export type Summary = Awaited<ReturnType<typeof load>>;
export async function load(id: string) {
	return { id, count: 1 };
}

export type Request = z.infer<typeof Request>;
export const Request = z.object({ id: z.string() });
```

The rule follows `typeof` queries through type alias expressions, including `keyof`, indexed access, tuples, mapped types, conditionals, and utility wrappers. For `typeof api.read`, the owner is the binding for `api`. An alias querying several local bindings has no single placement requirement.

Use those named aliases for inline callable extractions such as `Parameters<typeof load>[0]`. For `ReturnType<Read>`, put the result alias before the callable type alias or interface. A generic alias can use `ReturnType` with its own type parameter.

## Imported Values and Platform APIs

When deriving a type from a value in another module, import the type that module provides. If you own the module, declare and export the alias immediately before the value. The same guidance applies to qualified and renamed imports and queries such as `typeof import('./reports').load`.

```ts
import type { Summary } from './reports';

export function render(summary: Summary) {
	return summary.count;
}
```

If a third-party library or platform API provides no suitable named type, you may suppress the diagnostic on the alias line and explain why.

```ts
import { createClient } from 'example-client';

// oxlint-disable-next-line slopstopper/no-ad-hoc-return-type -- The library exports no type for this factory result.
type Client = ReturnType<typeof createClient>;
```

Use `eslint-disable-next-line` with the same rule ID and explanation in ESLint.

## No Autofix

Moving an alias can change its scope or public API. Naming or exporting the type requires the author's judgment.
