# `slopstopper/prefer-flat-promise-all`

CORE reports a fixed prefix and a final batch that can share one wait. For example, consider `const [head, ...items] = await Promise.all([first, ...tasks])` for `const [head, items] = await Promise.all([first, Promise.all(tasks)])`.

The rule requires simple bindings, an ordinary array batch and the global Promise. It skips multiple explicit groups, calls with recovery handlers and unknown batch types. Flattening can change enumeration, rejection order or scheduling. If the grouping is intentional, suppress the diagnostic on that line and explain why.
