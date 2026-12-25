import type { Entry } from './compose/index.ts';

const REFINE_MESSAGE =
	"Parse, don't validate. Encode the constraint in the schema, or use a `transform` that reports its issues and returns the parsed value.";

/** Zod schema rules. */
export const ZOD = {
	config: {
		jsPlugins: [{ name: 'slopstopper', specifier: '@bastidood/eslint-plugin-slopstopper' }],
		rules: { 'slopstopper/prefer-discriminated-union': 'error' },
	},
	restrictions: {
		properties: [
			{ property: 'refine', message: REFINE_MESSAGE },
			{ property: 'superRefine', message: REFINE_MESSAGE },
		],
	},
} satisfies Entry;
