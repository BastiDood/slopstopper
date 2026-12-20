# `slopstopper/prefer-shadowing`

Use an enclosing name again when the inner scope does not need the outer value. This rule checks every explicit object binding alias, including descriptive names such as `commentRange`. It also checks ordinary locals, parameters, and catch bindings with a numeric suffix, trailing underscores, an `inner`, `local`, or `shadow` prefix, or an `Inner` or `Local` suffix.

## Examples

```ts
const user = currentUser;
show(user);

// Incorrect
rows.map(({ user: innerUser }) => innerUser.id);

// Correct
rows.map(({ user }) => user.id);

// Both bindings are needed.
rows.map(({ user: other }) => compare(user, other));
```

## Fixes and Suggestions

The autofix removes an explicit alias that adds one of the disambiguators above. It updates references to that binding and preserves shorthand keys, so `{ innerUser }` becomes `{ innerUser: user }`.

Other aliases and names inferred from spelling receive suggestions. Review these when the distinction matters or an anonymous function or class would acquire a different name. The rule reports without an edit when aliases compete for one name, a comment would be lost, a JSDoc tag may refer to either name, or a reference such as a Svelte shorthand prop cannot be safely rewritten.

## Scope

The target must be a legal, unrestricted ASCII binding name declared as a value in an enclosing scope. The rule skips same-scope collisions, captures in either direction (including earlier reads, defaults and closures), dynamic scope, `var`, parameter properties, and names beginning with an underscore. An assignment alone cannot introduce a shadow.
