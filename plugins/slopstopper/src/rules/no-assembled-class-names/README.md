# `slopstopper/no-assembled-class-names`

Write each class name in full and combine names with `cn` or `tv`. Tailwind CSS only finds names that appear whole in the source, so a name assembled at runtime gets no styles.

## Examples

Incorrect:

```tsx
const classes = `pill pill-${tone}`;

const pill = <span class={classes} />;
const row = <div className={'row ' + className} />;
const list = <ul class={['list', className].join(' ')} />;
```

Correct:

```tsx
const pillStyle = tv({
	base: 'pill',
	variants: { tone: { danger: 'pill-danger', success: 'pill-success' } },
});

const pill = <span class={pillStyle({ tone })} />;
const row = <div className={cn('row', className)} />;
```

## What the Rule Checks

The rule reports template literals with expressions, `+`, `.join()`, and `.concat()` in any attribute whose name contains the word `class`. Examples are `class`, `className`, `class:list`, `inputClass`, and `enter-active-class`. In Svelte, it also reports text beside an expression, as in `class="a {b}"`.

It looks through conditions, arrays, objects, and the arguments of calls such as `cn`. It also follows `const` bindings in the same file, including local functions and `tv` styles. It reports the string where it is assembled.

## Limitations

- Imports, parameters, and reassigned variables are not followed.
- Function bodies with statements are not checked.
