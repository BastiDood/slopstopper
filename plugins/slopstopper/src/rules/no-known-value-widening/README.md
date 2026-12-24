# `slopstopper/no-known-value-widening`

Reports a value whose type the code already knows that flows into an explicit type that discards it.

A value has a known type when it is one of these, directly or through `const` bindings:

- An object, array, function, or class literal.
- A `new` expression.
- A literal, a template literal, or a unary expression.

The explicit type discards it when it is one of these, seen through global `Readonly`, `Partial`, `Required`, and `NonNullable`:

- `unknown` or `object`.
- An anonymous object type, an object type with an index signature, or a mapped type.
- A global `Record` with a `string`, `number`, `symbol`, or `PropertyKey` key.

A same-file alias names a contract. So it discards the type only when it resolves to `unknown`, `object`, or such a dictionary.

When the target is `unknown`, a typed parameter or stable local binding also supplies evidence of a known type. With TypeScript type information, the rule can also check inferred call results. It checks same-interface generic instantiations when a known argument becomes `unknown` and that parameter directly types a readable property.

The rule checks variable and class property annotations, assignments to an annotated variable, return types, and type assertions. An empty object literal may start a dictionary. Top-level `unknown` returns belong to `no-unknown-returns`.

It also reports a value with a known type, or a binding or call with an informative type, that a call passes to the `unknown` parameter of a same-file type guard. The guard only re-checks it.

## Examples

Incorrect:

```ts
const commands: Record<string, Command> = { start: startCommand };
const config = { retries: 3 } as object;
function store(value: string) {
	const opaque: unknown = value;
	return [opaque];
}
interface Result<T> {
	data: T;
}
function forward<T>(result: Result<T>): Result<unknown> {
	return result;
}

function isString(value: unknown): value is string {
	return typeof value === 'string';
}
isString('known');
```

Correct:

```ts
const commands = { start: startCommand } satisfies Record<string, Command>;
const handlers: Record<string, Handler> = {};
const labels: Record<Diet, string> = { vegan: 'V', omnivore: 'O' };

interface Commands {
	readonly start: Command;
}
const named: Commands = { start: startCommand };

// A named interface also lets later code assign optional members.
interface Update {
	title: string;
	summary?: string;
}
const update: Update = { title };
if (typeof summary !== 'undefined') update.summary = summary;
```

A variable annotation for a known object or dictionary can be replaced with a `satisfies` check. A named interface can describe the intended type when later code assigns additional members.

For a target that erases information to `unknown`, the message asks the author to preserve the known type or validate untrusted data where it enters.

## Suggestion

An `as` assertion involving an object or dictionary type gets a suggestion that replaces `as` with `satisfies`, which keeps the runtime value and checks it against the type.

The suggestion is no autofix, because later code may rely on the asserted type, such as adding keys to a dictionary. An angle-bracket assertion and every other report have no rewrite.

## Limitations

- Aliases, interfaces, and functions declared in other files are not resolved.
- For widening to `unknown`, type information can establish inferred source types. Other widening checks use same-file syntax.
- A destructuring declaration is not reported.
- A type assertion on an empty literal, `[]`, `{}`, or `null`, is left to `no-untyped-empty-initializer`, because `satisfies` would keep its empty type.
