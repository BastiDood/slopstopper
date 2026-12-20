import { defineRule } from '@oxlint/plugins';

import { arrayKind, LocalValues } from '#ast/array-values.ts';
import { typeServicesOf } from '#type-services.ts';

export const REQUIRE_ARRAY_REST = defineRule({
	meta: {
		type: 'suggestion',
		docs: { description: 'Account for the remainder when destructuring an array.' },
		schema: [],
		messages: {
			rest: 'Capture the remaining elements with ...rest. Check rest.length against the expected count or use the remainder.',
		},
	},
	create(context) {
		const services = typeServicesOf(context.sourceCode) ?? new LocalValues(context.sourceCode);
		return {
			ArrayPattern(node) {
				const tail = node.elements.at(-1);
				if (typeof tail === 'undefined' || tail?.type === 'RestElement') return;

				const { parent } = node;
				const owner = parent.type === 'AssignmentPattern' ? parent.parent : parent;
				// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Skip nested patterns.
				switch (owner.type) {
					case 'ArrayPattern':
					case 'Property':
					case 'RestElement':
						return;
					default:
						break;
				}

				const source = parent.type === 'AssignmentExpression' ? parent.right : node;
				if (arrayKind(services, source) === 'array') {
					context.report({ node, messageId: 'rest' });
				}
			},
		};
	},
});
