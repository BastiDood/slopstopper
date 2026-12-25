import SLOPSTOPPER from '@bastidood/eslint-plugin-slopstopper';
import type { ESLint, Linter } from 'eslint';
import { configs as astroConfigs } from 'eslint-plugin-astro';
import tseslint from 'typescript-eslint';

export interface AstroEntry {
	readonly configs: (Linter.Config | Linter.Config[])[];
	readonly extraFileExtensions: string[];
}

// The rules are typed for Oxlint, whose rule context type is incompatible with ESLint's even though ESLint runs the same
// rule objects as-is.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Oxlint's and ESLint's rule types do not overlap.
const PLUGIN = SLOPSTOPPER as unknown as ESLint.Plugin;

/** `eslint-plugin-astro` rules with type-aware parsing of `.astro` components. */
export const ASTRO: AstroEntry = {
	configs: [
		astroConfigs.recommended,
		{
			name: '@bastidood/eslint-config-astro/parser',
			// `eslint-plugin-astro` parses these files with `astro-eslint-parser`.
			files: ['**/*.astro'],
			// Astro blocks can omit `CORE`, which otherwise registers the plugin.
			plugins: { slopstopper: PLUGIN },
			rules: {
				'slopstopper/no-assembled-class-names': 'error',
				'slopstopper/prefer-class-conditions': 'error',
			},
			languageOptions: {
				parserOptions: {
					parser: tseslint.parser,
					// `astro-eslint-parser` supports `project` but not `projectService`.
					projectService: false,
					project: true,
				},
			},
		},
	],
	extraFileExtensions: ['.astro'],
};
