# `slopstopper/consistent-re-exports`

Enforces one form for every re-export. The rule decides per imported name, not per statement:

- When the file also uses the name, import it once and export it with a plain `export`.
- When the file does not use the name, write `export ... from` without importing it.

`import { A } from './x.ts'; export { B } from './x.ts';` stays valid when the file uses `A`, because the two statements cover different names.

## Examples

Incorrect:

```ts
// The source of `A` is repeated.
import { A } from './x.ts';
export { A } from './x.ts';
use(A);
```

```ts
// `B` is only passed along.
import { A, B } from './x.ts';
export { A, B };
use(A);
```

Correct:

```ts
import { A } from './x.ts';

export { A };
export { B } from './x.ts';

use(A);
```

## What Counts

- Any reference other than an export is a use, including a type position such as `const a: A` or `typeof A`.
- `export default A` is an export, so `export { A as default } from './x.ts'` replaces it when nothing else uses `A`.
- `export const B = A` is an export too, because `B` only renames `A`. It is a use when it has a type annotation, when the file also uses `B` or merges it with a type, or when the file uses `A` elsewhere.
- `export type B = A` is a use.
- Names match by what the source exports. `import { A as X }` and `export { A as Y } from` repeat the source when the file uses `X`. The plain form is `export { X as Y }`.
- `import type`, `export type`, and inline `type` follow the same two forms. If the file imports `A` only as a type but exports its value, the plain form needs a value import: `import { A } from './x.ts'; export { A };`.
- Sources match only with the same import attributes.

## Autofix

The fix moves all passed-along names of an import together, and all repeated names of an `export ... from` together. It applies only when it keeps the behavior:

- The module must still evaluate at the same point relative to other modules. Modules evaluate in the order in which the file first requests them, so removing `import { A } from './x.ts'` can move `./x.ts` behind another import. Type-only imports and exports evaluate nothing. TypeScript can also erase an import that the file uses only as a type, so such an import does not hold the module in place.
- No comment lies inside a statement that the fix rewrites, and none is attached to an import that the fix removes. Otherwise the report has no rewrite.
- No other export changes between a type and a value.

The rule offers a suggestion instead in these cases:

- The evaluation order can change, or the module would no longer evaluate.
- `export default A` or `export const B = A` becomes a direct export. Both keep the value that `A` has when the statement runs, while a direct export follows later changes.
- A comment is attached to a statement that the rewrite splits, because it may describe the name that moves away.
- A name becomes a value import while another plain `export` of it carries only its type.

If the program relies on the difference, suppress the report with a reason:

```ts
import { A } from './x.ts';
import './y.ts';

// oxlint-disable-next-line slopstopper/consistent-re-exports -- `./y.ts` needs the globals that `./x.ts` installs.
export { A };
```

## Limitations

- Namespace imports and `export * as` are not reported. In Oxlint, `oxc/no-barrel-file` rejects `export { N }` of a namespace import and `export * as N from`, but not `export default N`. ESLint has no equivalent.
- In Svelte, Astro, and Vue components, a name that is only passed along is not reported. Oxlint lints each script alone and cannot see that the template or another script uses the name. In ESLint, `svelte-eslint-parser` nests the scripts, so the rule does not check Svelte components at all.
- Only one rewrite per module is a fix, and fixes that rewrite the same statement apply one per pass. The others wait for the next `--fix` run or stay suggestions until then. A file that passes along names from many modules in one `export { ... }` can need several `--fix` runs.
- A fix moves every passed-along name of an import, including a name whose report is suppressed.
- `export * from` names nothing, so it never repeats a source.
- An import that the file neither uses nor exports is left to the compiler's `noUnusedLocals`.
- A name that merges with a local declaration is skipped, as are `import defer` and `import source`.
- `export { T } from` can name an interface, which syntax alone does not show. Without `verbatimModuleSyntax` or `isolatedModules`, TypeScript erases that request and requests with empty braces, so a fix that relies on one can change the evaluation order.
- Comments and `tsconfig.json` settings such as `jsxFactory` are not uses.
- The evaluation order assumes that modules run as ES modules. In CommonJS output, code between the import and the export can run before the module.
