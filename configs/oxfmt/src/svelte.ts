import type { OxfmtConfig } from 'oxfmt';

/**
 * Format `.svelte` components with Oxfmt's native formatter. Attributes whose value is a same-named expression use
 * the `{name}` shorthand.
 */
export const SVELTE = { svelte: { allowShorthand: true } } satisfies OxfmtConfig;
