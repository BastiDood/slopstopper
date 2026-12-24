import type { ESTree } from '@oxlint/plugins';

/** Oxlint and typescript-eslint represent absent optional syntax with null or undefined. */
export function hasNode(node: ESTree.Node | null | undefined) {
	return node !== null && typeof node !== 'undefined';
}
