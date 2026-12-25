import type { Entry } from './compose/index.ts';

/** Valibot schema rules. */
export const VALIBOT = {
	config: {
		jsPlugins: [{ name: 'slopstopper', specifier: '@bastidood/eslint-plugin-slopstopper' }],
		rules: { 'slopstopper/prefer-discriminated-union': 'error' },
	},
} satisfies Entry;
