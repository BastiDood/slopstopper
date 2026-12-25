import type { Entry } from './compose/index.ts';

/** Zod schema rules. */
export const ZOD = {
	config: {
		jsPlugins: [{ name: 'slopstopper', specifier: '@bastidood/eslint-plugin-slopstopper' }],
		rules: { 'slopstopper/prefer-discriminated-union': 'error' },
	},
} satisfies Entry;
