# `slopstopper/no-parenthesized-await-yield`

Report grouping parentheses directly around `await`, `yield` and `yield*`. For example, replace `(yield request).value` with `const response = yield request;` followed by `response.value`. Keep the binding in the same branch to preserve evaluation order.

Ordinary argument and condition delimiters such as `consume(await read())` and `if (await ready())` are allowed. The preset uses `unicorn/no-await-expression-member` for direct member access such as `(await request).method()` so it can retain Unicorn's fixes without duplicate reports.
