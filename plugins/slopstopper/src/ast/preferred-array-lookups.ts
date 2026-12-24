import type { ESTree } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { arrayKind, LocalValues } from '#ast/array-values.ts';
import { isStandardArrayMethod } from '#ast/known-arrays.ts';
import { hasOptionalLink, isCallee, isWriteTarget, outermostWrapper } from '#ast/members.ts';
import type { TypeServices } from '#type-services.ts';

/** A first-item lookup that the typed prefer-find rules on both hosts recognize. */
export function hasPreferredFind(
	node: ESTree.MemberExpression | ESTree.CallExpression,
	services: TypeServices | LocalValues,
) {
	if (node.optional) return false;

	if (node.type !== 'CallExpression') {
		if (!node.computed || !firstKey(node.property)) return false;

		const wrapper = outermostWrapper(node);
		return (
			!isCallee(wrapper) &&
			!isWriteTarget(wrapper) &&
			standardFilterTarget(node.object, services) !== null
		);
	}

	const { callee } = node;
	if (
		callee.type !== 'MemberExpression' ||
		callee.optional ||
		callee.computed ||
		callee.property.type !== 'Identifier' ||
		callee.property.name !== 'at'
	) {
		return false;
	}

	const index = onlyElement(node.arguments);
	return literalZero(index) && standardFilterTarget(callee.object, services) !== null;
}

/** The member that calls the standard array filter, when both hosts recognize the spelling. */
export function standardFilterTarget(
	node: ESTree.Expression,
	services: TypeServices | LocalValues,
) {
	if (node.type !== 'CallExpression' || hasOptionalLink(node)) return null;

	const { callee } = node;
	if (
		callee.type !== 'MemberExpression' ||
		callee.computed ||
		callee.property.type !== 'Identifier' ||
		callee.property.name !== 'filter' ||
		arrayKind(services, callee.object) === null
	) {
		return null;
	}

	return services instanceof LocalValues || isStandardArrayMethod(services, callee.property)
		? callee
		: null;
}

function firstKey(key: ESTree.Node) {
	return literalZero(key) || (key.type === 'Literal' && key.value === '0');
}

function literalZero(node: ESTree.Node | null) {
	return node?.type === 'Literal' && node.value === 0;
}
