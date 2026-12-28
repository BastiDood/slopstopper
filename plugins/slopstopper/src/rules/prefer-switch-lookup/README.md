# `slopstopper/prefer-switch-lookup`

Reports a constant lookup that reads better as a `switch` in its own function, which usually also runs faster. The lookup is one of these:

- An `||` chain of `===` comparisons against one value.
- An array, `Set`, `Map`, or object literal whose keys a `switch` case can name.
- A string literal that is only searched for single characters.

The rule sorts each table by what the code does with it: test membership, look up a value, or dispatch to a handler. Each of these operations has a limit on the number of entries.

- Above the limit, a membership test against an array or a chain becomes a `Set` instead.
- An array that holds other values, and that is only searched with `.includes`, becomes a `Set` too.

## Examples

Incorrect:

```ts
const vowel = c === 'a' || c === 'e' || c === 'i';

const IMAGE_TYPES = ['png', 'jpeg', 'gif'] as const;
const isImage = (extension: string) => IMAGE_TYPES.includes(extension);

const CLASSES = ['regression', 'flaky', 'inconclusive'] as const;
type TaskClass = (typeof CLASSES)[number];
const severity = (c: TaskClass) => CLASSES.indexOf(c);

const isEnd = (text: string, at: number) => ' \t\n'.includes(text.charAt(at));

const MIME_TYPES = new Map([
	['png', 'image/png'],
	['txt', 'text/plain'],
]);
const mimeType = MIME_TYPES.get(extension);

const HANDLERS = { create, update, remove };
HANDLERS[action](payload);

const IDS = rows.map(row => row.id);
const isKnown = (id: string) => IDS.includes(id);
```

Correct:

```ts
function isVowel(c: string) {
	switch (c) {
		case 'a':
		case 'e':
		case 'i':
			return true;
		default:
			return false;
	}
}

// `charAt` returns `''` past the end, which the string search also finds.
function isEnd(char: string) {
	switch (char) {
		case '':
		case ' ':
		case '\t':
		case '\n':
			return true;
		default:
			return false;
	}
}

type TaskClass = 'regression' | 'flaky' | 'inconclusive';

function severity(c: TaskClass) {
	switch (c) {
		case 'regression':
			return 0;
		case 'flaky':
			return 1;
		case 'inconclusive':
			return 2;
	}
}

function dispatch(action: Action, payload: Payload) {
	switch (action) {
		case 'create':
			return create(payload);
		case 'update':
			return update(payload);
		case 'remove':
			return remove(payload);
	}
}

const IDS = new Set(rows.map(row => row.id));
const isKnown = (id: string) => IDS.has(id);
```

## Limits

The benchmark below supports fixed limits of 16 entries for membership and value lookups and 24 for dispatch. A [string of characters](#strings-of-characters) has its own limit of 24 distinct characters, `characters`.

| Limit        | Operation                                | Reads                                                                                                                                                                                                                      |
| ------------ | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `membership` | Tests whether a value is one of the keys | `\|\|` chains, `A.includes(k)`, `A.indexOf(k)` compared for equality with `-1` or by `> -1`, `<= -1`, `>= 0`, or `< 0`, `A.some(predicate)`, `A.every(predicate)`, `S.has(k)`, `M.has(k)`, `k in O`, `Object.hasOwn(O, k)` |
| `values`     | Looks up the value of a key              | `O[k]`, `const { [k]: value } = O`, `M.get(k)`, `A[k]` on a dense tuple, or `A.indexOf(k)` and `A.findIndex(predicate)` read as positions, including a test of the value, as in `if (O[k])`                                |
| `dispatch`   | Calls the function found for a key       | `O[k](input)`, `O[k]?.(input)`, `M.get(k)?.(input)`, or `const h = O[k]` that is called and otherwise only tested                                                                                                          |

## Tables

The rule recognizes these containers with at least one entry, written at the lookup site or bound to a `const`.

- An array literal searched for [case comparands](#case-comparands), or a dense array literal indexed by position.
- A global `Set` built from an array of case comparands, or a global `Map` built from literal `[key, value]` entries whose keys are case comparands.
- An object literal with data keys and no spreads, accessors, or prototype setter. A computed key can be a case comparand, such as `{ [STATUS.Draft]: draftValue }`.

Type assertions and `satisfies` can wrap tables, entry lists, and entries. The global `Object.freeze` can wrap an array or object literal. Freezing a `Map` or `Set` leaves its entries mutable.

### Selecting Values

The keys or indices determine the cases. A case can select a primitive, object, tuple, or handler that the original table already initialized. Keep projections, destructuring, and tests of the selected value where they originally ran.

```ts
const LABELS = {
	draft: { ui: { text: 'Draft' } },
	sent: { ui: { text: 'Sent' } },
};
const row = LABELS[status];
const { text } = row.ui;
```

If the entries capture mutable values, allocate objects or functions, or call code, preserve their identity, evaluation order, and effects. For example, a case can return a snapshot initialized at the original table's scope and time. Even a membership test can use a table with initializer effects.

Preserve lookup behavior for missing keys and duplicate keys. For example, `T[key].value` can throw where `T[key]?.value` returns `undefined`. A `Map` uses the last value written for a duplicate key, and `find` and `findIndex` select the first matching row. Object and array indexing also coerce keys and can find inherited properties.

### Searching Arrays

The rule recognizes `includes`, `indexOf`, and simple `some`, `every`, `find`, and `findIndex` predicates. A predicate compares its element, or one own data field of a literal row, with a stable local name using strict equality. For `every`, only strict inequality qualifies, which tests that the key is absent.

```ts
const OPTIONS = [
	{ kind: 'list', caption: 'List view' },
	{ kind: 'grid', caption: 'Grid view' },
];
const caption = (kind: string) => OPTIONS.find(option => option.kind === kind)?.caption;
```

A row key must be a case comparand. A search that can expose the whole row requires frozen rows so that callers cannot change future matches. Predicates with additional conditions, dynamic field access, or calls are outside the rule's scope.

### Strings of Characters

A string literal, or a template literal without expressions, is a membership table of its distinct characters when every search looks for a single character. The rule recognizes `S.includes(c)` and the `indexOf` comparisons listed under `membership`, on an inline string or a `const`. A string above the `characters` limit is left alone.

`String.prototype.includes` searches for a substring, so the rule needs evidence that the argument is one character:

| Argument                                                   | Without Type Information                                                               | With Type Information           |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------- |
| `x.charAt(i)`                                              | Always                                                                                 | Always                          |
| `x[i]`, `x.at(i)`, or `c` in `for (const c of x)`          | `x` is a string literal, or a name annotated as `string` or initialized with a literal | The type of `x` is a string     |
| A union of single-character literals, such as `'+' \| '-'` | The written annotation, also through a same-file alias                                 | The type of the argument        |
| A name that is never reassigned                            | Its initializer is one of these                                                        | Its initializer is one of these |

A parameter `char: string` is no evidence, whatever its name. One literal type alone, as in `'a, b'.includes(COMMA)`, names a constant that is searched for in a text.

The rule offers no fix. `'abc'.includes('')` is `true`, while a `switch` over the characters returns `false`. When the argument can be `''`, as with `charAt` past the end of the text, the message says so. Add a `case '':` where the code relies on that result.

A `const` with any other use, such as a substring search, `S[i]`, or `S.indexOf(c)` read as a position, is left alone. An exported string stays for other modules, and each local character search is reported instead.

### Reads and Dispatch

The rule follows stable local aliases and allows `.length`, `.size`, and `typeof` queries. Iteration, passing the container on, static member reads such as `T.Draft`, or modifying entries leave a local table alone. An empty local `Map` can also supply cases when at least two consecutive `.set(key, value)` statements immediately follow its declaration. Each key must name a case, all reads must follow initialization in the same variable scope, and later writes disqualify the map. A read in a nested function could run before the last write, so the rule skips it.

A table called directly or through a local alias uses the `dispatch` limit when its selected values can be handlers. Membership tests and guards, such as `if (!handler)`, can accompany the calls. A mix of dispatch and value reads leaves the table alone. The rule skips calls of methods on a selected row. A direct call such as `T[k](input)` passes `T` as the receiver, so preserve it when the handler can use it.

### Exported Tables

An exported array or object frozen with `Object.freeze` can keep its existing export and receive diagnostics on individual local lookups. Frozen arrays searched by row keys need frozen rows too.

Other exported containers can change in another module, so the rule generally leaves them alone. One exception is an exported `const` object with 2 to `dispatch` distinct static keys whose values are all inline functions, methods, local function declarations, or local constants initialized with functions. Even without a local lookup, the rule suggests an exhaustive `switch` that returns the selected function. The rule skips non-arrow functions containing `this` because they can change the table through their receiver. Local mutation, enumeration, static member reads, or passing the object to another function suppress this suggestion. Check consumers before changing the export. The rule cannot see whether another module needs the whole registry.

```ts
export const CLASSES = Object.freeze(['low', 'medium', 'high'] as const);
export type Class = (typeof CLASSES)[number];

const rank = (c: Class) => CLASSES.indexOf(c);
```

## Above the Limit

- An `||` chain longer than the `membership` limit is reported as a `Set` of the values with one `.has` call.
- A bound array above the `membership` limit is reported as a `Set`. The autofix wraps the initializer in `new Set(items)` and renames each `.includes` to `.has`, keeping the quotes of a computed key such as `['includes']`. Both methods compare with `SameValueZero`, and no other name holds the literal, so the fix preserves behavior. It needs all of these:
  - Every read is an `.includes` call.
  - The binding has no type annotation.
  - No local or imported value named `Set` shadows the global.
- An inline array above the limit is reported, and the message asks to hoist it into a module-level `Set`.
- A `Set`, `Map`, or object above its limit is left alone.

## Arrays of Other Values

An array that is no table, such as `[a, b]` or `rows.map(row => row.id)`, is reported as a `Set` when all of these hold:

- Every read is `A.includes(x)`.
- The search runs more than once: there are several reads, or the one read sits in a function or a loop.
- The initializer builds an array, or names one.

The rewrite is the same as above. It is an autofix when the initializer builds an array that no other name holds:

- An array literal, `new Array`, `Array`, `Array.from`, or `Array.of`.
- A method that returns a new array, such as `map`, `filter`, `slice`, `flat`, or `with`, on a known array.

It is a suggestion in the other cases, where a `Set` copy can behave differently:

- The initializer names an array that another binding holds, as in `const KNOWN = ITEMS`. A `Set` copy stops seeing later changes through `ITEMS`.
- It calls `sort`, `reverse`, `fill`, or `copyWithin`, which return their receiver, so another name can hold the same array.
- It calls a new-array method on a receiver that is not known to be an array. A string has `concat` and `slice` too, and a string's `.includes` searches for a substring.
- It calls `split`, `splice`, or `toArray`, which build a new array only on a string, an array, or an iterator. The rule cannot see the type of the receiver.

## Case Comparands

A key counts when a `switch` case can name it:

- A string, number, boolean, or bigint literal, a template literal without expressions, or a negated number.
- An identifier bound to a same-file `const` whose initializer is such a literal, also through `as const` or `satisfies`.
- A member `E.A` of a same-file `enum E`.
- A member `K.A` of a same-file `const K` object literal, optionally `as const`, whose property `A` is such a literal.

These do not count:

- `null`, `undefined`, and other references, which guard or narrow a value instead of naming a case. So `x === null || x === y` is not reported.
- One constant compared with two values, as in `x === A || y === A`.

## Type Information

With `typescript-eslint` type information, a comparand also counts when its type is a single literal type: a string, number, or bigint literal, `true`, `false`, or an enum member. This covers imported and declared constants, as in `declare const A: 'a'`. Unions such as `boolean` or a whole enum, `any`, `unknown`, and `never` do not count.

## Guarded Alternatives

For `(x === A && a) || (x === B && b) || fallback`, a switch must still evaluate the fallback when the selected result is falsy. The rule reports these alternatives without a fix. Repeated identical comparisons alone do not count as different cases. When an outer decision already groups the comparisons or membership calls, `prefer-switch` reports the decision once.

## Negated Chains

The rule does not report `c !== 'a' && c !== 'e'`. `prefer-de-morgan` first rewrites it to `!(c === 'a' || c === 'e')`, and this rule then reports the positive chain inside, which becomes `!isVowel(c)`.

## Benchmark

The limits come from a benchmark of each table form against a `switch` on two JavaScript engines. It ran in November 2026 on one laptop with an AMD Ryzen 7 7435HS and Windows 11, with V8 in Node 26.12.1 and JSC in Bun 1.4.5.

### Method

- **Configurations.** Every combination of operation, table form, key count (1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, and 64), and input scenario is one configuration. Each configuration has its own generated lookup function and its own generated loop, so that every call site sees one function and the engine can inline it.
- **Inputs.** 75% of the inputs hit a key, spread evenly over the keys, and 25% miss. Every configuration builds its own input strings, because table lookups change a runtime string in V8 on first use, so shared inputs would hand one strategy strings that another had already converted.
- **Routing handlers.** Each key's handler computes `(x * c) ^ i` with its own constants, so that choosing the handler is most of the cost. The calling `switch` and the tables call the same declared functions, which isolates the dispatch. The loop keeps its sum a 32-bit integer, so the optimized code never falls back to floating point.
- **Isolation.** V8 ran under Node's built-in `node:bench` (`--experimental-bench`), one fresh child process per run. JSC ran under Bun with the same warm-up, sample count, batching, and order. Each process ran the configurations in its own shuffled order, so slow drift spreads over all of them.
- **Compiler tiers.** Each V8 loop was forced to TurboFan before measuring, and every loop was still in TurboFan after its last sample. Every JSC loop was compiled by its optimizing DFG tier.
- **Samples.** Each configuration took 10 warm-up and 10 measured samples in each of 6 processes; the interned and integer scenarios took 25 measured samples per process. A sample repeats the loop over 4,096 inputs for at least 2 ms, except in the new-string scenarios below. On the interned and integer data, 6 processes × 10 samples gave intervals within a few percent of 6 × 25. Fewer processes widened them more than fewer samples did.
- **Statistics.** A configuration's time is the median of its samples in nanoseconds per lookup, including the loop that reads the next input. Its 95% interval comes from a hierarchical bootstrap with 2,000 resamples, which draws whole processes first and then samples within each. The ratio of a `switch` to a table pairs the two by process. The `switch` is slower at a key count when the whole interval of the ratio lies above 1.

```ts
// One sample of one configuration, outside the timer: fresh inputs and a minor collection where the scenario needs them.
if (config.fresh) {
	config.inputs = config.sources.map(runtimeCopy);
	gc({ type: 'minor' });
}
const start = process.hrtime.bigint();
for (let r = 0; r < config.repetitions; ++r) {
	for (const input of config.inputs) accumulator = (accumulator + config.lookup(input)) | 0;
}
const nanosecondsPerLookup =
	Number(process.hrtime.bigint() - start) / (config.repetitions * config.inputs.length);
```

### Input Scenarios

| Scenario                             | Keys                                                                                           | Lookups                                                                                                                                                                                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Interned                             | Random lowercase words of 3 to 12 letters                                                      | The interned copies that literals use. Literals, `Object.keys` results, and short `JSON.parse` strings such as `"png"` are interned in V8.                                                                                                      |
| New string each lookup               | Random words                                                                                   | A string built at runtime that no lookup has seen, such as `path.extname(file).slice(1)`, a template literal, or `.toLowerCase()`. Each sample builds 65,536 new strings and a minor collection outside the timer, then looks each one up once. |
| New shared-prefix string each lookup | `item_000`, `item_001`, and so on, all the same length, like `user.created` and `user.deleted` | As above                                                                                                                                                                                                                                        |
| Same runtime string reused           | Random words                                                                                   | One runtime-built string is looked up again and again. The table lookups convert it on first use, which makes their later lookups cheaper, while `switch`, `===`, and `includes` leave it as it is.                                             |
| Same shared-prefix string reused     | Shared-prefix keys                                                                             | As above                                                                                                                                                                                                                                        |
| Small integers                       | The numbers 0 to n − 1                                                                         | The numbers themselves                                                                                                                                                                                                                          |

### Results

Each cell is the largest key count at which a `switch` is not slower than the named table, with every smaller count also not slower. 64+ means it was not slower anywhere from 1 to 64 keys, and 0 means it was slower even with one key.

V8 (Node 26.12.1):

| Input                                | `Set.has` | `Map.get` | `obj[k]` | `Object.hasOwn` | `includes` | `indexOf` | Dispatch vs. object | Dispatch vs. `Map` |
| ------------------------------------ | --------- | --------- | -------- | --------------- | ---------- | --------- | ------------------- | ------------------ |
| Interned                             | 24        | 24        | 64+      | 64+             | 64+        | 64+       | 64+                 | 64+                |
| New string each lookup               | 64+       | 64+       | 64+      | 64+             | 64+        | 6         | 64+                 | 64+                |
| New shared-prefix string each lookup | 16        | 16        | 16       | 16              | 6          | 2         | 24                  | 32                 |
| Same runtime string reused           | 2         | 6         | 6        | 8               | 64+        | 64+       | 24                  | 24                 |
| Same shared-prefix string reused     | 1         | 1         | 3        | 4               | 32         | 3         | 8                   | 6                  |
| Small integers                       | 64+       | 4         | 4        | 64+             | 64+        | 64+       | 64+                 | 64+                |

JSC (Bun 1.4.5):

| Input                                | `Set.has` | `Map.get` | `obj[k]` | `Object.hasOwn` | `includes` | `indexOf` | Dispatch vs. object | Dispatch vs. `Map` |
| ------------------------------------ | --------- | --------- | -------- | --------------- | ---------- | --------- | ------------------- | ------------------ |
| Interned                             | 64+       | 64+       | 64+      | 24              | 64+        | 64+       | 64+                 | 64+                |
| New string each lookup               | 64+       | 64+       | 64+      | 64+             | 64+        | 64+       | 64+                 | 64+                |
| New shared-prefix string each lookup | 64+       | 64+       | 64+      | 64+             | 64+        | 64+       | 64+                 | 64+                |
| Same runtime string reused           | 64+       | 64+       | 8        | 0               | 64+        | 1         | 64+                 | 64+                |
| Same shared-prefix string reused     | 48        | 48        | 6        | 1               | 64+        | 64+       | 1                   | 64+                |
| Small integers                       | 6         | 6         | 6        | 64+             | 64+        | 64+       | 64+                 | 6                  |

At 16 keys on V8, a `switch` takes this fraction of the time of `Set.has` or `Map.get`, with its 95% interval:

| Input                                | `switch` ÷ `Set.has` | `switch` ÷ `Map.get` |
| ------------------------------------ | -------------------- | -------------------- |
| New string each lookup               | 0.44 (0.39–0.56)     | 0.45 (0.38–0.57)     |
| Interned                             | 0.64 (0.62–0.68)     | 0.65 (0.59–0.79)     |
| New shared-prefix string each lookup | 0.75 (0.62–0.84)     | 0.87 (0.64–1.09)     |
| Same runtime string reused           | 4.47 (2.75–5.44)     | 3.04 (2.26–3.56)     |
| Small integers                       | 0.38 (0.30–0.47)     | 1.08 (0.84–1.23)     |

A new runtime string is the case that favors a `switch` most. On V8, `Set.has`, `Map.get`, and `obj[k]` take 55 to 80 ns on a string that no lookup has seen, while a `switch` over 2 keys takes about 13 ns. V8 compares the cases of a string `switch` one after another, so its cost grows with the key count and with a shared prefix: with 64 new shared-prefix strings, a `switch` takes about 210 ns.

### Defaults

The limits are the largest key counts at which a `switch` is faster than or about even with a `Set`, a `Map`, or an object on V8 for interned strings, new strings, and small-integer membership, and on JSC for interned and new strings:

- `membership: 16` and `values: 16` hold for interned strings, for new strings, and for new shared-prefix strings, which turn slower at 24 keys.
- `dispatch: 24` holds on V8 for every scenario except the reused shared-prefix string, which turns slower at 8 to 12 keys.

Against an array, a `switch` and `includes` or `indexOf` both compare the entries one after another, and they stay within 2 times of each other at every size measured. The largest gap is V8's `indexOf` with new shared-prefix strings, 1.8 times faster than a `switch` at 32 keys.

The limits cost speed in these cases:

- On V8, code that looks up the same runtime-built string again and again. A membership test turns slower than `Set.has` from 3 keys, or 2 with shared-prefix keys, and at 16 keys lookups run 3 to 4.5 times slower. With shared-prefix keys, value lookups turn slower from 2 to 4 keys and dispatch from 8 to 12 keys.
- On V8, value lookups with small integer keys run 1.1 to 1.25 times slower from 6 keys, although the intervals at 16 and 32 keys include 1.
- On JSC, small integer keys turn slower than `Set.has`, `Map.get`, `obj[k]`, and dispatch through a `Map` from 8 keys, and a reused runtime string makes `Object.hasOwn`, `obj[k]`, and dispatch through an object faster than a `switch` from 1 to 12 keys.

A project whose lookups mostly reuse runtime strings, or whose keys share long prefixes, can lower the limits. `{ membership: 2, values: 2, dispatch: 24 }` is not slower on V8 in any scenario except the reused shared-prefix string, and `{ membership: 1, values: 1, dispatch: 6 }` is not slower on V8 in any scenario.

### Single Characters

A second benchmark measured strings used as sets of characters. It ran in December 2026 on V8 only, with Node 26.12.1. The method is the same, with 10 warm-up and 10 measured samples in each of 6 processes, except for these points:

- Each lookup reads one character with `text.charAt(i)` from a text of 4,096 printable ASCII characters. The loop with `charAt` alone takes about 2.2 ns per lookup, which every time below includes.
- 75% of the characters are in the set in one scenario, and 10% in the other.

Each cell is the median time in nanoseconds per lookup with 75% hits. The ratios carry their 95% interval.

| Characters | `switch` | `S.includes` | `S.indexOf` | `Set.has` | `switch` ÷ `S.includes` | `switch` ÷ `Set.has` | `switch` ÷ `Set.has`, 10% hits |
| ---------- | -------- | ------------ | ----------- | --------- | ----------------------- | -------------------- | ------------------------------ |
| 4          | 4.1      | 17.3         | 18.2        | 7.0       | 0.24 (0.18–0.30)        | 0.58 (0.35–0.78)     | 0.39 (0.34–0.45)               |
| 8          | 4.1      | 19.5         | 20.1        | 7.0       | 0.21 (0.13–0.24)        | 0.58 (0.50–1.07)     | 0.56 (0.49–0.73)               |
| 16         | 5.7      | 22.2         | 22.5        | 7.4       | 0.26 (0.22–0.46)        | 0.77 (0.67–1.41)     | 0.93 (0.77–1.38)               |
| 24         | 8.5      | 24.5         | 25.3        | 7.2       | 0.35 (0.31–0.55)        | 1.17 (0.76–1.92)     | 1.10 (0.91–1.19)               |
| 32         | 10.6     | 27.2         | 27.8        | 7.5       | 0.39 (0.24–0.68)        | 1.42 (0.86–2.47)     | 1.77 (0.83–2.49)               |
| 48         | 14.1     | 24.3         | 25.7        | 7.7       | 0.58 (0.51–0.73)        | 1.84 (1.05–2.14)     | 1.75 (1.55–2.07)               |
| 64         | 23.4     | 28.3         | 27.6        | 8.1       | 0.83 (0.76–1.30)        | 2.88 (2.25–3.62)     | 2.64 (2.37–4.24)               |

A `switch` is faster than the string search it replaces at every size up to 48 characters. Against `Set.has`, it is about even at 16 and 24 characters. At 32 characters its median is 1.4 to 1.8 times slower, although the intervals include 1, and from 48 it is slower in both scenarios. So `characters: 24` is the largest measured size at which a `switch` is faster than or about even with a `Set`.

### Limits of the Benchmark

- One machine with no CPU pinning or frequency lock. Many configurations varied by more than 15% between processes, which the bootstrap intervals include. Differences of 2 times or more hold in every process, while differences near 1.1 times do not.
- Nothing was measured past 64 keys. The single-character benchmark measured no size between 24 and 32, and it did not run on JSC.
- With new shared-prefix strings, V8's `includes` overtakes a `switch` past 6 keys, by up to 1.5 times at 64 keys. Both compare the keys one after another, so the two stay close.
- The handlers of the routing benchmark do almost no work. Real handlers that do more shrink every dispatch difference.

## Limitations

- Without type information, imported constants never count as case comparands. A `let` variable counts only through the type tier, when its type is a single literal type.
- Only the `Set` rewrite has a fix. A `switch` needs a function name and a place, which the rule cannot choose.
- A string that contains characters outside the Basic Multilingual Plane, such as emoji, is not reported, because `charAt` and an index read only half of such a character.
- Only `===` counts in a chain. `==` comparisons and `&&` chains are not reported.
- The compared value of a chain must be an identifier, `this`, `super.name`, or a member chain with static keys. Calls and dynamic keys such as `a[k]` are not compared.
- Only contiguous runs count in a chain. An operand that does not fit ends the run, and the next comparison can start a new one, so one chain can hold several runs on different values. Each run is reported once, and nested `||` chains count as one chain.
- Tests in a branch decision owned by `prefer-switch` are left to that rule.
- `k in O` and `O[k]` also find inherited keys such as `toString`, which a `switch` does not. Check that the looked-up keys cannot name an inherited property before rewriting.
- A table initialized in a `let` declaration is outside the rule's scope. Stable `let` aliases of a `const` table can participate.
