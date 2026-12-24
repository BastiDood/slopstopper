# `slopstopper/no-repeated-calls`

Review calls whose results are used more than once along the same execution path. The rule compares token spelling and local bindings, ignoring comments and whitespace. It has no catalogue of function or method names.

For example, `input.trim().length > 0 ? input.trim() : fallback` evaluates the same call twice on the successful path. Compute it where the first call runs.

```ts
const label = input.trim();
return label.length > 0 ? label : fallback;
```

The rule compares calls with simple, unchanged primitive inputs. It recognizes imported functions, resolved globals, simple local helpers and methods on known strings. It skips discarded calls, optional calls, separate branches, reassigned inputs and arbitrary object receivers. A separate check catches applying the same zero-argument string method to its own result, including through a local constant.

Matching syntax cannot establish equal results or absence of side effects. Calls such as `format(s)` can read external state, and repeated `s.split(',')` calls can intentionally create independent arrays. Keep those calls separate when freshness or effects matter and suppress the diagnostic locally. The rule has no automatic fix.
