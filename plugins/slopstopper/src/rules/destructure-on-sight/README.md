# `slopstopper/destructure-on-sight`

When every property read takes the first slot of a known tuple, the suggestion can bind that slot directly, as in `{ query: [query], describe: [describe] }`. Calls that depend on a tuple receiver and writes keep the tuple itself.

Reports a binding whose uses read static properties, as in `x.p`, or extract fields with a `const` pattern at the start of a function or loop body. Destructure these values where they are bound. The rule checks function parameters, `const` declarations, and `const` bindings in `for (const item of items)` and `for await (const item of items)` headers. It also checks early destructuring of names inside existing parameter and loop patterns.

Any other use takes the value whole and exempts the binding: passing, returning, assigning, spreading, or comparing it, `in`, `instanceof`, and `typeof`, a method call `x.m()` that needs `this`, a member write, update, or `delete`, an optional read `x?.p`, which would throw when destructured from a nullish value, a computed read `x[k]`, and any use from a nested function, which would capture a snapshot instead of reading the property live.

The rule also reports when a loop destructures a value at the start of its body and then stores the whole value alongside extracted fields in multiple pushed records. Review whether the records need the whole value. This diagnostic has no suggestion.

A read that narrows, such as `x.type === 'a'`, usually narrows a union whose other properties only some members have, so destructuring them would not type-check. A read counts as narrowing when it is an operand of `===`, `!==`, `==`, `!=`, or `in`, a `switch` discriminant, or the operand of `typeof`. Without type information, a narrowing read exempts the binding.

The rule also checks adjacent `const` declarations. If the second declaration destructures the first binding and nothing else uses it, combine the patterns. For example, `const { output } = await build(options); const [script] = output;` becomes `const { output: [script] } = await build(options);`. Keep `output` when you also check `output.length`. A defined first element does not rule out extra files.

For nested bindings, the rule follows only the last property at each object level. A later getter could change the value before the second declaration runs. The rule also skips bindings inside array patterns because closing the outer iterator can run user code.

The adjacent declaration check covers unannotated bindings initialized from existing names, property reads, primitive literals, and simple calls, including awaited calls. It skips complex initializers and arguments such as object and array literals or callbacks. A pattern can change TypeScript inference even through a generic call. Removing a binding can also change the runtime name of an anonymous function or class.

## Examples

Incorrect:

```ts
function area(size: Size) {
	return size.width * size.height;
}
const user = load();
greet(user.name);

for (const { candidate, pattern } of matches) {
	const { file, line } = candidate;
	record(file, line, pattern);
}
```

Correct:

```ts
function area({ width, height }: Size) {
	return width * height;
}
const { name } = load();
greet(name);

for (const {
	candidate: { file, line },
	pattern,
} of matches) {
	record(file, line, pattern);
}

// `user` is used whole.
const user = load();
save(user);
greet(user.name);
```

## Autofix

The rule offers a suggestion, not an autofix. Destructuring reads each property once, at the binding, while `x.p` reads it at each use. If the object is a `Proxy` or has getters or properties that change between the binding and its reads, the two differ, so suppress the diagnostic.

The suggestion replaces the binding name with a pattern of the read properties in the order of their first read, keeps any type annotation and default value, and replaces every `x.p` with `p`. A bare arrow parameter gets parentheses.

An early object or tuple pattern can move into its parameter or loop header. For object patterns with additional static reads, the suggestion can add the missing properties and reuse existing aliases. Pattern annotations, computed keys, defaults inside the moved pattern, rest bindings, and name conflicts can prevent a suggestion.

A binding whose only read is `length` keeps its name in an alias, so `const trimmed = line.trimStart()` and `trimmed.length` become `const { length: trimmedLength } = line.trimStart()` and `trimmedLength`.

Two or more parameters of one function that each read only the same property are reported together, on the first of them. The suggestion destructures the property out of each under the parameter's own name, so `(left, right) => left.position - right.position` becomes `({ position: left }, { position: right }) => left - right`.

The rule reports without a suggestion when a property name is a reserved word, when a name would clash with or shadow another binding or a global that the code reads, when a comment inside a read would be dropped, or when the function body has a `'use strict'` directive, which forbids a destructured parameter.

## Type Information

With typescript-eslint type information, the rule reports a binding exactly when every read property exists on every member of the binding's type, whether or not a read narrows. A narrowing read of a type that is no union, such as `x.type === 'a'` on `{ type: 'a' | 'b'; b: number }`, is reported, and a read of a property that only some union members have is not.

## Limitations

- `let` and `var` bindings, reassigned parameters, optional parameters, rest parameters, parameter properties, and exported `const` declarations are exempt.
- A private member read `x.#p` counts as a whole use.
