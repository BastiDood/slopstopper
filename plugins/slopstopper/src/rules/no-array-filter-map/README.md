# `slopstopper/no-array-filter-map`

Reports `xs.filter(f).map(g)` and `xs.map(f).filter(g)` on an array, which builds an intermediate array and walks the elements twice. The receiver counts as an array when it is an array literal, a `map`, `filter`, `flatMap`, `flat`, `slice`, `concat`, `toSorted`, `toReversed`, `toSpliced`, or `with` call on a known array, a never-reassigned binding annotated as an array or tuple type, `Array<T>`, or `ReadonlyArray<T>`, or a `const` initialized with a known array. With type information, the receiver also counts when the type checker resolves the inner method to the standard one of `Array` or `ReadonlyArray`. Iterator helper pipelines are lazy already and stay unreported.

Use `.reduce` to allocate only the result array. A conditional `.flatMap` that returns singleton and empty arrays creates temporary arrays for both kept and discarded elements. For example, replace `users.flatMap(user => (user.active ? [user.email] : []))` with the email reducer below.

## Incorrect

```ts
const emails = users.filter(user => user.active).map(user => user.email);
const names = ids.map(lookup).filter(Boolean);
```

## Correct

```ts
const emails = users.reduce<string[]>((found, user) => {
	if (user.active) found.push(user.email);
	return found;
}, []);

const names = ids.reduce<string[]>((found, id) => {
	const name = lookup(id);
	if (name) found.push(name);
	return found;
}, []);
```

## No Autofix

Combining the passes can change callback order, indices, and the array passed to each callback. Check these dependencies before rewriting the chain.

## Limitations

- Without type information, a receiver without local array evidence is not reported, such as a call result or an unannotated parameter.
- Typed arrays and other array-like receivers are not reported.
- Pairs other than `filter` with `map`, such as `map` with `map`, are not reported.
