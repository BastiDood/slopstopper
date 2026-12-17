# `slopstopper/prefer-de-morgan`

Reports an `&&` or `||` chain whose negated operands outnumber what De Morgan's law leaves behind. A negated operand is `!x`, `a !== b`, or `a != b`. The rewrite `!a && !b && c` → `!(a || b || !c)` leaves one outer `!` plus one negation per operand whose negation still negates, and the rule reports when that count is strictly smaller. A positive operand gains a negation. So do `!!x` and `!(a !== b)`, which become `!x` and `a !== b`, and a relational comparison that does not flip (see [Autofix](#autofix)).

## Positions

A bare `!(a && b)` reads no better than the negated operands, so the rule reports only where another rule removes the outer `!` afterwards:

- The whole test of an `if` with an `else` that is no `else if`. `no-negated-condition` then swaps the branches of `if (!(a && b)) {} else {}`.
- The whole test of a ternary. `no-negated-condition` then swaps the branches of `!(a && b) ? a : b`.
- An `&&` chain of `!==` comparisons of one value against literals or constants, anywhere. Constants include local literal-valued `const` bindings, enum members, and literal properties of local `const` objects. With type information, imported or declared constants also qualify when their type is a single literal or enum member. The rewrite `x !== 1 && x !== 2` → `!(x === 1 || x === 2)` holds a positive chain that `prefer-switch-lookup` then extracts into a named function, as in `!isSmall(x)`.

Guards without `else`, `if` tests followed by `else if`, loop conditions, values, returns, arguments, and chains nested in other chains are not reported. Parentheses around the whole test do not matter.

`no-negated-group` distributes every other `!(a && b)` over its group, but leaves alone the `!(a && b)` that is the whole test of an `if`-`else` or a ternary and the negated `===` run of one value that this rule produces.

## Examples

Incorrect:

```ts
if (!a && !b) {
} else {
}

const v = !a || !b || !c || d ? 1 : 2;

const w = x !== 1 && x !== 2;
```

Correct:

```ts
if (a || b) {
} else {
}

const v = a && b && c && !d ? 2 : 1;

const w = !isSmall(x);

// Two negations either way.
const u = !a && !b && c ? 1 : 2;

// No `else` swaps the branches.
if (!a && !b) {
}
```

## Autofix

The fix wraps the chain in `!(a && b)`, swaps `&&` and `||`, and negates each operand in place:

- `!x` becomes `x`.
- `!!x` cancels out and becomes the negation of `x`, so `!!y` becomes `!y` and `!!(a === b)` becomes `a !== b`.
- `!==`, `!=`, `===`, and `==` become `===`, `==`, `!==`, and `!=`.
- `<`, `<=`, `>`, and `>=` become `>=`, `>`, `<=`, and `<` when typescript-eslint type information proves that both operands are `string`, or both are `bigint`. Neither can be `NaN`.
- Any other operand gets a `!`, outside its own parentheses, or with added parentheses when it binds looser than `!`, as in `!(x < 1)`.

Comments, grouping parentheses, and line breaks survive. The rewrite keeps the operand order, so it evaluates the same operands and short-circuits at the same point.

The rewrite produces a `boolean`, where `!a && p` can return `p` itself. In every reported position the result stays the same: a test reads only the truthiness of the chain, and a chain of `!==` comparisons already produces a `boolean`.

## Suggestions

A comparison with `NaN` is always `false`, so `!(a > b)` and `a <= b` differ when an operand is `NaN` or converts to it, as `undefined` does. Without the proof above, the fix keeps `!(a > b)`, and a suggestion flips every relational comparison instead. Oxlint provides no type information, so there the flip is always a suggestion. When only the flips reduce the negations, as in `!a && !b && x > y ? 1 : 2` → `!(a || b || x <= y) ? 1 : 2`, the suggestion is the only rewrite. Apply it when no operand can be `NaN`. Otherwise, suppress the diagnostic.

## Limitations

- Only nesting with the same operator joins a chain. `!a && (!b || !c)` holds two chains, and the rule judges each one on its own.
- `??` chains are not reported.
