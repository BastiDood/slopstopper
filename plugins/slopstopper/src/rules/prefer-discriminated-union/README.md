# `slopstopper/prefer-discriminated-union`

Use a discriminated union when every option is an object with a different literal in the same property. The schema then reads the tag, checks one option, and reports the issues of that option. A plain union tries every option.

## Examples

Incorrect:

```ts
const Response = v.union([
	v.object({ status: v.literal('success'), data: v.string() }),
	v.object({ status: v.literal('failed'), error: v.string() }),
]);
```

Correct:

```ts
const Response = v.variant('status', [
	v.object({ status: v.literal('success'), data: v.string() }),
	v.object({ status: v.literal('failed'), error: v.string() }),
]);
```

## Libraries

| Library | Reported              | Preferred                 |
| ------- | --------------------- | ------------------------- |
| Valibot | `union`, `unionAsync` | `variant`, `variantAsync` |
| Zod     | `union`               | `discriminatedUnion`      |

The rule follows imports, so it recognizes `import * as v`, `import { z }`, and `import { union }`.

## Suggestion

The suggestion replaces the function and adds the tag. It is no autofix because the new schema reports different issues. A named import such as `import { union }` gets no suggestion because the rewrite needs another import.

## Limitations

- Options, the options array, and tags can be `const` bindings in the same file. Imported schemas are not followed.
- The rule skips a union when any option is not a direct object schema, as in `z.object({ ... }).strict()` or `v.pipe(v.object({ ... }))`.
- Tags can be literals or members of one enum. The rule does not compare members of different enums.
