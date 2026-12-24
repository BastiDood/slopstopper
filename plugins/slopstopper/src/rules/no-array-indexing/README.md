# `slopstopper/no-array-indexing`

Destructure fixed forward positions. Keep computed lookups such as `vertices[middle]` in a binary search. The rule checks fixed reads, including returns, arguments, optional chains, comparisons, and reads after a length check. It applies even when the code also passes the whole array elsewhere.

## Matching an Array

If exactly one defined value must be present, check both the value and the remaining length.

```ts
function requireOne([path, ...rest]: readonly string[]) {
	if (typeof path === 'undefined' || rest.length > 0) {
		throw new Error('Expected exactly one path');
	}
	return path;
}
```

For two required values, use `[a, b, ...rest]` and check both bindings. In `[a, , ...rest]`, the comma skips the second position. An empty `rest` then proves there are at most two elements. Keep a separate length check if the skipped element must exist.

A length check alone accepts a hole. Checking only the first value accepts extra elements, including an explicit `undefined`. If `undefined` is a valid element, keep the original length check. Checking `paths.length` also avoids copying a large tail into `rest`. The rule leaves this choice to the caller.

## Choosing an Access Pattern

| Read                                      | What to do                                                                                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `items[0]`, `items['0']`, `items.at(0)`   | Use `const [first, ...rest] = items`. Check `typeof first === 'undefined'` if a value is required.                                               |
| `items[1]`, `items.at(1)`                 | Use `const [, second, ...rest] = items` or bind both elements.                                                                                   |
| `items?.[0]`, `items?.at(0)`              | Handle the missing array before destructuring it. Preserve the original short circuit.                                                           |
| `items[3]`                                | Bind meaningful positions together. For a distant position, avoid long runs of commas. Consider a named field or a tuple if the layout is fixed. |
| `items[i]`, `items[i + 1]`, `items.at(i)` | Keep the computed lookup.                                                                                                                        |
| `items[-1]`                               | Use `items.at(-1)` to get the last element.                                                                                                      |
| `items[items.length - 1]`                 | Use `items.at(-1)`. CORE delegates this case to `unicorn/prefer-at`.                                                                             |
| `pair[0]` on a known tuple                | Use `const [name] = pair` when binding the value. CORE also requires destructuring before an inline read.                                        |

A literal index or a local `const` initialized directly with one counts as fixed. A computed expression stays exempt even when TypeScript infers a literal type. Negative bracket keys name properties. Use `.at(-1)` to count from the end, and remember that passing a failed `findIndex` result to `.at()` also selects the last element.

CORE checks fixed forward tuple reads in expressions, declarations and plain assignments. Tuple patterns do not require a rest element.

The rule skips writes, updates, deletion, and direct calls or tagged templates through an element. Extracting a function before calling it can change its `this` value. A read used to reach another property still counts, as in `items[0].name = name`.

## Scope and Suggestions

Oxlint and untyped ESLint use local evidence such as array literals, array annotations, local type aliases, rest parameters, array factories, standard array copies, `Object.keys`, and `split` on a known string. For direct `for...of` loops over locally identifiable `Map` and `ReadonlyMap` values, they recognize entry tuples and array or tuple types declared for keys and values. They recognize tuple annotations and `as const` array literals. They can miss imported types and arbitrary call results.

With type information, ESLint checks the receiver at the read, including constrained generics and nullable arrays. A union of tuples follows the tuple policy. A union containing both arrays and tuples follows the array policy. Strings, typed arrays, numeric dictionaries, and unions with unrelated receivers are outside this rule.

Use `prefer-destructuring` alongside this rule, as CORE does. The native rule handles direct numeric bracket reads in unannotated declarations and plain assignments, including tuples. This rule covers other fixed reads such as `return items[0]`, `items['0']` and `items.at(0)`. `destructure-on-sight` checks where a binding belongs and can still move a pattern to a parameter or loop header.

A simple unannotated `const` declaration reading literal position zero or one can receive an editor suggestion. The suggestion changes only the binding. `require-array-rest` then asks how to handle the remainder. There is no autofix. Destructuring follows the iterator and can visit earlier elements, while an indexed read can skip them. Suppress the diagnostic if the access must preserve these semantics.

## Options

- `checkInlineTuples` also reports fixed forward tuple reads inside expressions, including tuple properties of locally annotated records. Optional chains keep their short-circuit behavior. CORE enables this option. The standalone rule defaults to `false`.
- `preferFind` leaves direct `items.filter(fn)[0]` and `items.filter(fn).at(0)` on proven arrays to the type-aware `prefer-find` rule. Enable it where that rule runs. This option defaults to `false`.
