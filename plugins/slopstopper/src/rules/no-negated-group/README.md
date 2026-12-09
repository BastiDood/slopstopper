# `slopstopper/no-negated-group`

Reports a `!` applied to an `&&` or `||` group, as in `!(a && b)` or `!(a || b)`. Distributing the negation over the operands with De Morgan's law reads better. When the condition guards a block, inverting it into an early return often reads best.

The rule leaves to [`prefer-de-morgan`](../prefer-de-morgan/README.md) the `!(...)` that is the whole test of a ternary or of an `if` whose `else` is no `else if`, where `no-negated-condition` swaps the branches instead, and a negated `||` chain of `===` comparisons of one value against literals or constants, as in `!(x === 1 || x === 2)`, which [`prefer-switch-lookup`](../prefer-switch-lookup/README.md) extracts into a named function.

The rule also leaves a group whose distribution would put more than one `!(…)` around its operands, as in `!(x instanceof A && 'k' in x)`. One `!(…)` around the group reads better. A nested group that stays negated counts as one.

## Examples

Incorrect:

```ts
if (!(a && b)) {
	run();
}

const v = !(a || b) && c;
```

Correct:

```ts
if (!a || !b) {
	run();
}

const v = !a && !b && c;

// `no-negated-condition` swaps the branches.
if (!(a && b)) {
} else {
}

// `prefer-switch-lookup` extracts the chain into a named function.
const w = !(x === 1 || x === 2);

// Distributing would leave two `!(…)`.
const u = !(x instanceof A && 'k' in x);
```

## Autofix

The fix removes the `!` and the group's parentheses, swaps `&&` and `||`, and negates each operand in place:

- `!!x` cancels out and becomes the negation of `x`, so `!!(a === b)` becomes `a !== b`.
- `!x` becomes `x` where only the truthiness of the result is read: the test of an `if`, a loop, or a ternary, or the operand of `!`, directly or through `&&` and `||` chains. It also becomes `x` when `x` is a comparison, which is already a `boolean`. Elsewhere, `!x` becomes `!!x`, which `no-implicit-coercion` then rewrites to `Boolean(x)`.
- `!==`, `!=`, `===`, and `==` become `===`, `==`, `!==`, and `!=`.
- `<`, `<=`, `>`, and `>=` become `>=`, `>`, `<=`, and `<` when typescript-eslint type information proves that both operands are `string`, or both are `bigint`. Neither can be `NaN`.
- Any other operand gets a `!`, outside its own parentheses, or with added parentheses when it binds looser than `!`, as in `!(x < 1)`.

A nested group with the same operator joins the chain, as in `!(a && (b && c))` → `!a || (!b || !c)`. A nested group with the other operator becomes a negated group of its own, which the next pass distributes. The result gets parentheses when its parent binds tighter, as in `!(a && b) && c` → `(!a || !b) && c`.

The rewrite keeps the operand order, so it evaluates the same operands and short-circuits at the same point. Every operand of the result is a `boolean` or is read only for its truthiness, so the result stays the same. The rule reports without fixing when a comment outside the group would be dropped.

## Suggestions

A comparison with `NaN` is always `false`, so `!(a > b)` and `a <= b` differ when an operand is `NaN` or converts to it, as `undefined` does. Without the proof above, the fix keeps `!(a > b)`, and a suggestion flips every relational comparison instead. Oxlint provides no type information, so there the flip is always a suggestion. When only the flips leave at most one `!(…)`, as in `!(a > b && a < k)` → `a <= b || a >= k`, the suggestion is the only rewrite. Apply it when no operand can be `NaN`. Otherwise, suppress the diagnostic.

## Limitations

- `??` groups are not reported, because `??` has no De Morgan dual.
