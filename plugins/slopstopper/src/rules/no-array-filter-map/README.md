# `slopstopper/no-array-filter-map`

Reports consecutive `.filter` and `.map` passes on an array, including two filters or two maps. Each pair builds an intermediate array and walks the elements twice. This also applies when a private local `const` holds the first result and the next statement uses it once as the receiver of the second pass. Iterator helper pipelines are lazy already and stay unreported.

Combine independent predicates in one filter or compose transformations in one map. A mixed pair can use `.reduce` to allocate only the result array.

## Incorrect

```ts
const emails = users.filter(user => user.active).map(user => user.email);
const names = ids.map(lookup).filter(Boolean);
const active = users.filter(user => user.active);
const visible = active.filter(user => user.visible);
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

const visible = users.filter(user => user.active && user.visible);
```

## No Autofix

Combining the passes can change callback order, indices, and the array passed to each callback. Check these dependencies, sparse arrays, and type narrowing before rewriting the chain.

## Limitations

- Without type information, the rule uses local evidence such as literals, array or tuple annotations, and standard array factories and copies. With type information, both methods must resolve to standard array methods.
- Shared results, typed arrays, and custom collections are outside the rule's scope.
