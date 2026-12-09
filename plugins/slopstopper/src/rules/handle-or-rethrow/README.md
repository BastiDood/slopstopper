# `slopstopper/handle-or-rethrow`

Reports a `catch` clause that binds the caught error but neither references it nor rethrows. A `catch` clause either uses the error to recover from, record, or inspect it, or it rethrows: unchanged when the error is unexpected, wrapped with `{ cause }` when it translates an expected error.

## Examples

Incorrect:

```ts
try {
	g();
} catch (error) {}

try {
	return g();
} catch (error) {
	return fallback;
}
```

Correct:

```ts
// Rethrow unexpected errors unchanged.
try {
	g();
} catch (error) {
	if (!(error instanceof NotFound)) throw error;
	return fallback;
}

// Wrap expected errors with `cause`.
try {
	g();
} catch (error) {
	throw new AppError('x', { cause: error });
}

// Recover and record.
try {
	g();
} catch (error) {
	logger.warn(error);
	return fallback;
}
```

## Limitations

- A `throw` counts when it leaves the `catch` body: not inside a nested function or class, and not inside the `try` block of a nested `try` that catches it. The thrown value does not matter, so `throw other` counts as a rethrow.
- Any reference to the binding counts as using it, so passing `error.message` or using the error inside a callback (`setTimeout(() => report(error))`) is not reported.
- An unbound `catch` is not reported. `preserve-caught-error` with `requireCatchParameter: true` requires a binding only when the `catch` throws a new error, so an unbound `catch` that recovers without throwing passes both rules.
