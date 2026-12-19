import type { CreateRule, ESTree } from '@oxlint/plugins';

import { IntersectionIndex } from '#ast/extendable.ts';

/**
 * Reports an object type literal nested anywhere in the type of a type alias: in a union, an intersection, a function
 * type, a generic argument, a tuple, and so on. A literal inside a reported literal is not reported again. An alias
 * whose whole type is one literal is left to `typescript/consistent-type-definitions`, an intersection that
 * `needless-type-intersection` reports is left to that rule, and an empty `{}` has no useful interface to replace it.
 */
export const NO_ALIAS_OBJECT_TYPE = {
	meta: {
		type: 'suggestion',
		docs: {
			description:
				'Disallow object type literals inside type aliases in favor of named interfaces.',
		},
		messages: {
			aliasObjectType:
				'Declare this object shape in `{{alias}}` as a named `interface` and reference it: named interfaces give readable errors and declarations.',
		},
		schema: [],
	},
	create(context, intersections = new IntersectionIndex(context.sourceCode)) {
		return {
			TSTypeLiteral(node) {
				if (node.members.length === 0) return;

				const alias = enclosingAlias(node);
				if (alias === null || intersections.covers(node.parent)) return;

				context.report({
					node,
					messageId: 'aliasObjectType',
					data: { alias: alias.id.name },
				});
			},
		};
	},
} satisfies CreateRule;

/**
 * The type alias whose type a literal is nested in, or `null` for a whole alias or a literal inside another literal.
 */
function enclosingAlias(literal: ESTree.TSTypeLiteral) {
	for (let child: ESTree.Node = literal; child.parent !== null; child = child.parent) {
		const { parent } = child;
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only an enclosing literal or alias ends the walk, so `default` covers the rest.
		switch (parent.type) {
			case 'TSTypeLiteral':
				return null;
			case 'TSTypeAliasDeclaration':
				return parent.typeAnnotation === child && child !== literal ? parent : null;
			default:
		}
	}
	return null;
}
