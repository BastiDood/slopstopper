# `slopstopper/prefer-iterator-collection`

CORE assumes runtime support for iterator helpers. Collect standard array, map and set iterators with `.toArray()`. Where a simple arrow consumes the result immediately, consider running the operation on the iterator first. Inspect callbacks and mutation before changing snapshot semantics.

The rule checks sole spreads, single-argument `Array.from` and immediate helper calls after `.toArray()`. It skips custom methods without standard collection evidence. CORE disables `unicorn/prefer-spread` and `unicorn/no-useless-spread`. Their fixes can introduce another prohibited spread or replace an array with a lazy iterator. If the runtime lacks iterator helpers, suppress the diagnostic and explain the compatibility constraint.
