# Terminology

These definitions apply only to `group-related-statements`.

- **Statement List** means the ordered siblings in a block, a static block, or one switch case.
- **Paragraph** means contiguous siblings that establish or perform one operation. A blank line separates adjacent Paragraphs.
- **Boundary** means the space between two consecutive siblings, accounting for comments attached to either one.
- **Binding** means the resolved local variable introduced by a declaration. A destructuring pattern can introduce several Bindings.
- **Acquisition** obtains a value from an existing source.
- **Derivation** computes a value from one or more Bindings.
- **Consumption** uses an established value at runtime.
- **Validation** checks a value to decide how execution proceeds.
- **Construction** initializes or populates a result, including through a conditional write or a loop.
- **Capture** refers to a Binding from another function scope. It does not prove immediate Consumption.

# Boundaries

Infer Paragraphs independently of existing spacing. A Binding can outlive its Paragraph. Only fix whitespace at a Boundary with clear evidence. Leave declarations in source order.
