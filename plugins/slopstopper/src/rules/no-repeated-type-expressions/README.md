# `slopstopper/no-repeated-type-expressions`

Name a repeated `keyof` expression, indexed access or generic application within a type declaration or annotation. For example, `[keyof Servers, ...(keyof Servers)[]]` repeats the same key type.

```ts
type ServerKey = keyof Servers;
type ServerKeys = [ServerKey, ...ServerKey[]];
```

The same check covers `[Row['id'], Row['id']]` and two properties of one interface that use `ReadonlyMap<string, Vertex>`. Reusing a simple name or primitive is fine.

The rule compares tokens, ignoring whitespace and comments. It reports a repeated outer expression once, so repeating `Box<keyof T>` does not also report its inner `keyof T`. It keeps separate declarations and nested binding scopes independent and skips conditional type boundaries. Direct duplicate union and intersection members belong to `typescript/no-duplicate-type-constituents`.

`no-duplicate-type-constituents` handles an identical branch and its nested expressions. Distinct branches such as `Promise<keyof A> | Array<keyof A>` still repeat `keyof A`.
