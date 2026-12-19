# `slopstopper/merge-exclusive-branches`

Reports two adjacent `if` statements without `else` whose tests cannot both be true because they split on one condition `C`. One test holds `C` and the other holds its negation, each as the whole test or as a top-level `&&` operand. A negation is `!C`, or `x !== A` for `x === A` and `x != A` for `x == A`. One `if (C) { a(); } else { b(); }` states the split as one decision. This rule owns every such split except one that completes a `prefer-switch` decision on two or more distinct values, as in `if (x === B) return; if (x === A) a(); if (x !== A) b();`.

Conditions match structurally: identifiers, `this`, member chains with static keys, `undefined`, and literals. Calls never match, because they can return a different value each time.

## Examples

Incorrect:

```ts
if (isThrowing && isRecorded) report('logAndRethrow');
if (!isThrowing && !isReferenced) report('swallowed');

if (kind !== 'leaf') visit(children);
if (kind === 'leaf') emit(value);
```

Correct:

```ts
if (isThrowing) {
	if (isRecorded) report('logAndRethrow');
} else if (!isReferenced) {
	report('swallowed');
}

if (kind === 'leaf') {
	emit(value);
} else {
	visit(children);
}
```

## Autofix

The fix applies only when the merge keeps the behavior:

- Each read must be stable. A local binding must have one definition and no writes after initialization. Imports, mapped parameters in sloppy code, loose comparisons, and member reads can change or trigger additional work. Even if the first branch returns, a getter can run again when its first result fails the test.
- `C` and its negation are the first operands of their tests, with no parentheses grouping them with the next operand, so the merge skips no operand that the original tests evaluate before the split.
- No comment lies in the text that the merge drops, such as next to `C` or before the consequent.

The fix writes `if (C) <branch> else <branch>`, with the branch of the test that holds `C` first, so the result has no negated condition. A branch is the consequent alone when its test is only the split, and `if (<rest>) <consequent>` otherwise. The first branch gets braces unless it is a block already, so that the `else` binds to the outer `if`. The second branch follows as `else <consequent>` or `else if (<rest>) <consequent>`. Each consequent keeps its text, and comments between the two statements stay before the `else`.

## When the First Branch May Change the Condition

Otherwise the report says that the first branch may change `C`, and the rule offers a suggestion instead of a fix. The suggestion declares `const <name> = C;` on its own line before the first `if` and merges on `<name>`, so both branches see the value from before the first branch ran. The name is the member's property name, as in `const ready = this.ready;`. Identifiers and comparisons get no suggestion, and neither does a name that a binding in scope or a global read in scope already uses.

When the first branch is meant to change the condition, so that both branches can run, suppress the report with a reason:

```ts
// oxlint-disable-next-line slopstopper/merge-exclusive-branches -- `init` sets `ready`, so the second branch runs after it.
if (!this.ready) this.init();
if (this.ready) this.start();
```

## Limitations

- Only two adjacent `if` statements count. In a run of three, the first two are reported, and the merged `if` then has an `else`, so the third is not.
- Direct `eval` or `with` disables automatic merging throughout the file.
- Comparisons match only with the same operand order, so `x === 1` and `1 !== x` do not split. Relational operators such as `<` and `>=` do not split, because `NaN` fails both.
