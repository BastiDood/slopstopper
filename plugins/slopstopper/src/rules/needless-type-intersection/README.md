# `slopstopper/needless-type-intersection`

Reports intersections of object literals, arrays, and extendable type references wherever they appear. Reuse the name of a type alias when replacing its entire definition. For an inline intersection, extract a named interface and reference it at the original site. Use `extends` for named bases and put additional members in the interface body. For array bases, use `Array<T>` or `ReadonlyArray<T>`. TypeScript checks for conflicting members when it declares the interface.

## Examples

Incorrect:

```ts
interface SessionOptions {
	readonly options: Except<Options, Isolation> & { cwd: string };
}

declare function configure(tools?: ToolFeatures & Pick<CodexSettings, 'allowedDomains'>): void;
type Result = (Base & { value: string }) | null;
```

Correct:

```ts
interface QueryOptions extends Except<Options, Isolation> {
	cwd: string;
}

interface SessionOptions {
	readonly options: QueryOptions;
}

interface AgentSettings extends ToolFeatures, Pick<CodexSettings, 'allowedDomains'> {}
declare function configure(tools?: AgentSettings): void;

interface Value extends Base {
	value: string;
}
type Result = Value | null;
```

These intersections need a primitive, a type parameter, or a union as a base, so the rule leaves them alone.

```ts
// Keyword constituents, such as branded primitives.
type UserId = string & { __brand: 'UserId' };

// A type parameter, which an interface cannot extend.
type W<T> = T & { a: 1 };

// The keys of Partial<T> depend on the caller's type argument.
declare function use<T>(options: Partial<T> & { traceId: string }): void;

// A union constituent.
type V = Base & ({ a: 1 } | { b: 2 });
```

`no-alias-object-type` skips object literals that form part of a reported intersection. It still checks other literals in the same alias.

## Limitations

- Without type information, the rule follows local type aliases and assumes external references are extendable. With a TypeScript project, it also checks resolved bases for unions, primitives, and type parameters.
- Some generic types lack statically known members, and bases can have incompatible properties. Check the extracted interface with TypeScript. Keep the intersection and suppress the diagnostic if the interface would change the contract.
- The rule has no automatic fix. Choosing a name and scope for an inline interface and resolving member conflicts require judgment.
