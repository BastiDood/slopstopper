import type { ESTree, SourceCode } from '@oxlint/plugins';

/** Preserve token boundaries and spelling while ignoring whitespace and comments. */
export function tokenKey(sourceCode: SourceCode, node: ESTree.Node) {
	let key = '';
	for (const { value } of sourceCode.getTokens(node)) key += `${value.length}:${value}`;
	return key;
}
