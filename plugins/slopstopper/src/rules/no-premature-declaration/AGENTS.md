# Declaration Placement

Use these terms when working on declaration placement and its shared Paragraph analysis.

- **Paragraph** means adjacent statements that carry out one piece of work. Dependencies and control structure can provide evidence of a Paragraph regardless of blank lines.
- **Statement List** means an ordered set of sibling statements in one block, static block, or switch clause, including the statements of a function body.
- **Binding** means a name introduced by a declaration and resolved by the linter's scope manager.
- **Consumption** means a runtime use of a Binding after its initialization. A use in an immediately executing control body belongs to the enclosing statement in the Statement List.
- **Acquisition** means starting work or obtaining a resource whose start, lifetime, or disposal may matter independently of Consumption.
- **Capture** means a reference to a Binding from a nested function or another deferred execution context.
- **Snapshot** means a value read at a particular time that may change if evaluated later. Mutable property reads, spreads, and reads of reassigned bindings can take Snapshots.

Use the shared Paragraph index to find the start of the first consuming work. Keep moves within the original Statement List and preserve cohesive setup, acquisition, and snapshot timing. Use suggestions for declaration moves because evaluation order and early-exit paths can affect behavior.
