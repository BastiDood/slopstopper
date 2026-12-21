# `slopstopper/no-ad-hoc-return-type`

Keep the inferred result type immediately before the function or variable that produces it. When a caller needs a name for that result, it can reuse the alias even if the implementation changes. Let TypeScript infer ordinary call results.

## Examples

The rule reports these uses even when the caller and function share a file.

```ts
const load = async () => ({ count: 1 });
function render(summary: Awaited<ReturnType<typeof load>>) {
	return summary.count;
}
type Summary = Awaited<ReturnType<typeof load>>;
```

Give the result a name immediately before the declaration. Comments and blank lines can separate the two.

```ts
export type Summary = Awaited<ReturnType<typeof load>>;
export const load = async () => ({ count: 1 });
```

In another module, import the named type. Deriving it from an imported function still triggers the rule, even next to the import.

```ts
import type { Summary } from './reports';

function render(summary: Summary) {
	return summary.count;
}
```

## Scope

The rule checks the built-in `ReturnType`. It ignores local and imported types with that name. The alias can wrap the result in single-argument types such as `Awaited` and `NonNullable`. Using `ReturnType` inside a property or parameter still counts as an inline use.

For `typeof api.read`, the alias belongs immediately before the declaration of `api`. For a callable type, it belongs immediately before the type alias or interface. A generic alias can also refer to its own type parameter. Globals and imported targets have no local declaration to pair with the alias.

## No Autofix

Choosing a result name, reusing an existing type, or exporting a new one requires knowledge of the module's public API.
