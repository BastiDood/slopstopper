# `slopstopper/prefer-class-conditions`

State each condition in a `cn` call in its most direct form.

| Situation                        | Preferred form          |
| -------------------------------- | ----------------------- |
| One class or nothing             | `{ 'a': condition }`    |
| One of two classes               | `condition ? 'a' : 'b'` |
| One class per value of a subject | A `tv` variant          |

## Examples

Incorrect:

```ts
cn('pill', isOpen ? 'pill-open' : null);
cn('pill', isOpen && 'pill-open');
cn({ 'pill-open': isOpen, 'pill-closed': !isOpen });
cn({ 'pill-low': severity === 'low', 'pill-high': severity === 'high' });
```

Correct:

```ts
cn('pill', { 'pill-open': isOpen });
cn(isOpen ? 'pill-open' : 'pill-closed');

const pillStyle = tv({
	variants: { severity: { low: 'pill-low', high: 'pill-high' } },
});
pillStyle({ severity });
```

## Autofix

The first two forms are fixed automatically unless the code to replace contains a comment. Two opposite conditions are only fixed when they are the whole object. There is no fix for `tv` variants because the new style needs a name and a place.

## Limitations

- Only direct arguments of a function named `cn` are checked.
- A condition on a class that is not a known string, as in `isOpen ? className : null`, is not reported. An object key would turn a missing `className` into the class name `undefined`.
