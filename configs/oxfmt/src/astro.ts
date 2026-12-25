import type { OxfmtConfig } from 'oxfmt';

/** Format Astro code blocks in MDX using the project's `@astrojs/compiler-rs` package. */
// oxlint-disable-next-line slopstopper/prefer-scalar-constants -- Consumers pass the whole entry to `compose`.
export const ASTRO = { astro: true } satisfies OxfmtConfig;
