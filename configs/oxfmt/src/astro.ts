import type { OxfmtConfig } from 'oxfmt';

/** Format Astro code blocks in MDX using the project's `@astrojs/compiler-rs` package. */
export const ASTRO = { astro: true } satisfies OxfmtConfig;
