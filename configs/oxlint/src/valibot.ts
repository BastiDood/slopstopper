import type { Entry } from './compose/index.ts';

const CHECK_MESSAGE =
	"Parse, don't validate. Encode the constraint in the schema with a built-in action, or use a `rawTransform` that reports its issues and returns the parsed value.";

/** Valibot schema rules. */
export const VALIBOT = {
	config: {
		jsPlugins: [{ name: 'slopstopper', specifier: '@bastidood/eslint-plugin-slopstopper' }],
		rules: { 'slopstopper/prefer-discriminated-union': 'error' },
	},
	restrictions: {
		syntax: [
			{
				selector:
					'MemberExpression[object.name="v"][property.name=/^(?:c|partialC|rawC)heck(?:Async)?$/]',
				message: CHECK_MESSAGE,
			},
			{
				selector:
					'ImportDeclaration[source.value="valibot"] > ImportSpecifier[imported.name=/^(?:c|partialC|rawC)heck(?:Async)?$/]',
				message: CHECK_MESSAGE,
			},
		],
	},
} satisfies Entry;
