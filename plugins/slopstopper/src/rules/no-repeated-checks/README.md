# `slopstopper/no-repeated-checks`

A terminating guard for `null` or `undefined` also rules out that same value later in the same statement list. The rule reports the repeated test even across intervening work when the local binding has no writes. It skips mutable properties, live imports and reassigned variables.

Reports the second check of the same condition in adjacent statements or within one expression, as in `render(user?.name, user?.email)`. Group the work under one `if`. A run of three or more checks gets one report. Comments and blank lines keep the run together. An unrelated statement ends it.

Optional reads and calls, `??` fallbacks and explicit absence tests can all check the same identifier or static member path. A single `user?.address?.city` checks two different values, `user` and `user.address`.

Two ternaries or `if` statements can share a test even when one negates it, reverses the operands of an equality comparison or starts a longer `&&` chain with it. Adjacent `if` statements that split on a condition and its negation belong to `merge-exclusive-branches`. Comparisons against distinct case values belong to `prefer-switch` when they form a switch decision.

## Examples

Incorrect

```ts
const displayName = user?.name;
const contact = user?.email;

width = landscape ? 1920 : 1080;
height = landscape ? 1080 : 1920;

if (enabled && visible) render();
if (enabled && interactive) listen();
```

Correct

```ts
let displayName: string | undefined;
let contact: string | undefined;
if (typeof user !== 'undefined') {
	displayName = user.name;
	contact = user.email;
}

if (landscape) {
	width = 1920;
	height = 1080;
} else {
	width = 1080;
	height = 1920;
}

if (enabled) {
	if (visible) render();
	if (interactive) listen();
}
```

## Suggestion

The rule offers an editor suggestion when the statements check a stable local binding. It never applies the rewrite automatically.

- For repeated ternaries, the suggestion assigns the values in one `if`-`else`. It changes local `const` declarations to `let` and preserves explicit type annotations.
- For optional calls and reads, one guard checks the receiver. New locals stay unassigned when the receiver is absent. The example above assumes `user` can be undefined. Check for `null` too if the type permits it.
- For a shared leading `&&` operand, the outer `if` checks that operand and each inner `if` keeps its remaining test.

Review the inferred types before applying the suggestion. If the guard would enclose an entire helper, `prefer-caller-guard` can ask you to move the check to the caller.

## Type Information

With type information from ESLint, a truthiness test on a nullable object can match an optional access on the same value. A nullable string or number can also be falsy when present. Without type information, as in Oxlint, the rule matches explicit absence checks such as `typeof user !== 'undefined'` with optional accesses.

## Limitations

- Separate conditional arms, function bodies and loop bodies have independent checks. A write to the receiver or a parent property ends the run.
- Calls such as `getUser()?.name` can return a different value each time and never match. Static member paths can match even when a getter or a write through an alias changes the value. Suppress intentional rechecks with a reason.
- Comments inside the replacement, mixed statement forms and multiple checks within one expression prevent a suggestion. When rewriting by hand, preserve evaluation order and keep property fallbacks such as `user.name ?? 'Anonymous'` if the property itself can be absent.
