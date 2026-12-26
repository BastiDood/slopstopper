# `slopstopper/no-diluted-narrowing`

Reports a function that narrows a value and then returns only a boolean. The compiler forgets what the function proved, so the caller must check the same value again or throw an "impossible" error.

Return the narrowed value or a discriminated union. Let the caller narrow the result. An `x is T` signature is no remedy. TypeScript does not check it, and `no-type-predicates` bans it.

## Examples

Incorrect:

```ts
class Account {
	// The caller still holds `Email | undefined` after a `true`.
	canNotify({ email }: Team, hasConsent: boolean) {
		const isAllowed = hasConsent || !this.#needsConsent;
		return typeof email !== 'undefined' && isAllowed;
	}

	isListed({ members }: Team) {
		return this.id !== null && members.has(this.id);
	}

	// `isListed` does not narrow `this.id`, so this method repeats its condition.
	async open(team: Team) {
		if (this.id === null || !team.members.has(this.id)) return;
		return await loadProfile(team, this.id);
	}
}
```

Correct:

```ts
class Account {
	emailOf({ email }: Team, hasConsent: boolean) {
		if (this.#needsConsent && !hasConsent) return;
		return email;
	}

	idIn({ members }: Team) {
		if (this.id !== null && members.has(this.id)) return this.id;
	}

	async open(team: Team) {
		const id = this.idIn(team);
		if (typeof id === 'undefined') return;
		return await loadProfile(team, id);
	}
}
```

## What Counts as Narrowing

The rule reads the conditions that must hold for the function to return `true`, and those for `false`. It follows `&&`, `||`, `!`, `const` tests, and `if` guards that return `true` or `false`. A condition narrows when it proves that a value is not `null` or `undefined`, or when it matches a literal or constant, as in `shape.kind === 'circle'` or `typeof x === 'string'`.

The rule then reports the function in one of three cases:

1. **A caller narrows the value again.** Code that runs only after the proof holds uses `x!`, `x?.y`, `x ?? y`, or the same comparison on the same value. This covers calls by name, through `this`, and through a getter on `this`. It also covers a result stored in a `const`.
2. **Another member of the class repeats the whole condition** and then reads the proven field of `this`. The condition must have at least two parts.
3. **The function merges an absence check of one parameter with an unrelated condition**, and code that the rule cannot see can call it. Nothing else in the function reads that parameter. The check therefore only tells the caller whether the value is usable.

## Type Information

The rule works from syntax alone. With type information from ESLint, it also skips functions whose result is no boolean, absence checks on types without `null` or `undefined`, and case comparisons on values that are no union. It then knows whether a check against `null` still leaves `undefined`, and it recognizes a call as a boolean operand in the third case.

## Limitations

- A boolean about the value itself is fine, such as `value === undefined || value === ''` or `user !== null && user.expiry > now`. The rule reports it only when a caller narrows the value again.
- TypeScript infers a type predicate for a function that only checks whether a parameter is present or matches a case, as in `x => x !== null`. Callers keep the narrowing, so the rule skips it. An explicit `boolean` return type prevents that inference.
- The third case covers exported functions and class members that are not private. It skips functions and fields with a written function type, members of classes that extend another class or implement an interface, getters, object members, and inline callbacks. Another contract can require their boolean. It also skips a function that tests another value for absence, as in `previous === null && next !== null`. Without types, every operand of the result must be a boolean by its syntax or its annotation. Suppress the diagnostic if a caller only needs the answer.
- A second check of a property is necessary when the property can change in between. The rule therefore ignores a check after a write to the property or an `await`, and one inside a callback or a loop that the call is not part of. For a case comparison, it also ignores a check after a call on or with the same object.
- The rule finds repeated checks within one file. It does not follow calls on other objects such as `account.isListed(team)`, callbacks passed to `filter`, `some`, or `every`, or a `has` followed by a `get`.
- Truthiness tests such as `!!value` do not count as narrowing. Bindings that are written again have no stable value to follow.

There is no automatic fix. A new return type changes every caller, and callers in other files are not visible.
