import type { ESTree } from '@oxlint/plugins';

const EXPRESSION_CONTINUATION_REGEX = /^(?:[([`+\-/<.!]|as$|satisfies$)/u;

/** Whether the token could attach to an expression on the preceding line through ASI. */
export function canContinueExpression({ value }: ESTree.Token) {
	return EXPRESSION_CONTINUATION_REGEX.test(value);
}
