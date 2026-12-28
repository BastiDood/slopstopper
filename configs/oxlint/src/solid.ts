import type { Entry } from './compose/index.ts';

const FOR_MESSAGE =
	'Render the list with `<For>`. It keeps the elements of unchanged items, while `.map` creates every element again.';

/** Matches a ternary that is a child of a JSX element, not the value of an attribute. */
const JSX_CHILD_TERNARY =
	':matches(JSXElement, JSXFragment) > JSXExpressionContainer > ConditionalExpression';

/** Solid rules. */
export const SOLID = {
	config: {
		jsPlugins: [{ name: 'slopstopper', specifier: '@bastidood/eslint-plugin-slopstopper' }],
		rules: {
			'slopstopper/no-assembled-class-names': 'error',
			'slopstopper/no-optional-template-iteration': 'error',
			'slopstopper/prefer-class-conditions': 'error',
		},
	},
	scopedRestrictions: [
		{
			// Astro components also contain JSX, but have no `<For>` or `<Show>`.
			files: ['**/*.jsx', '**/*.tsx'],
			restrictions: {
				syntax: [
					{
						selector:
							'CallExpression[callee.property.name="map"] > ArrowFunctionExpression > :matches(JSXElement, JSXFragment).body',
						message: FOR_MESSAGE,
					},
					{
						selector:
							'CallExpression[callee.property.name="map"] > ArrowFunctionExpression > BlockStatement > ReturnStatement > :matches(JSXElement, JSXFragment)',
						message: FOR_MESSAGE,
					},
					{
						selector: `${JSX_CHILD_TERNARY}:matches([consequent.raw="null"], [alternate.raw="null"], [consequent.type="Identifier"][consequent.name="undefined"], [alternate.type="Identifier"][alternate.name="undefined"], [consequent.operator="void"], [alternate.operator="void"])`,
						message:
							'Render the branch with `<Show>` instead of a ternary with an empty branch.',
					},
					{
						// A ternary that also has an empty branch is reported above.
						selector: `${JSX_CHILD_TERNARY}[consequent.type=/^JSX/][alternate.type=/^JSX/]:matches([test.left.operator="typeof"][test.right.type="Literal"][test.right.value="undefined"], [test.right.type="Identifier"][test.right.name="undefined"], [test.right.operator="void"])`,
						message:
							'Render the value with `<Show when={value} fallback={...}>` instead of a check for `undefined`. Its callback receives the value without `undefined`.',
					},
				],
			},
		},
	],
} satisfies Entry;
