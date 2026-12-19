import type { CreateRule } from '@oxlint/plugins';

import { IntersectionIndex } from '#ast/extendable.ts';

/** Reports object intersections wherever a named interface can replace them. */
export const NEEDLESS_TYPE_INTERSECTION = {
	meta: {
		type: 'suggestion',
		docs: {
			description: 'Disallow object intersections that a named interface can replace.',
		},
		messages: {
			needlessIntersection:
				'Declare `interface {{name}}` with the combined members. Use `extends` for named bases so TypeScript checks for conflicting members.',
			inlineIntersection:
				'Extract this intersection into a named interface. Use `extends` for named bases and put additional members in the interface body.',
		},
		schema: [],
	},
	create(context, intersections = new IntersectionIndex(context.sourceCode)) {
		return {
			TSIntersectionType(node) {
				const { parent } = node;
				if (intersections.covers(parent) || !intersections.covers(node)) return;
				if (parent.type === 'TSTypeAliasDeclaration') {
					context.report({
						node: parent,
						messageId: 'needlessIntersection',
						data: { name: parent.id.name },
					});
				} else {
					context.report({ node, messageId: 'inlineIntersection' });
				}
			},
		};
	},
} satisfies CreateRule;
