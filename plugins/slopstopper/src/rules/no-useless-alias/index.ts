import { defineRule, type Reference, type Variable } from '@oxlint/plugins';

import {
	BindingIndex,
	constReads,
	findVariable,
	isValueUse,
	unwrittenDefinition,
} from '#ast/bindings.ts';
import { hasNode } from '#ast/has-node.ts';

export const NO_USELESS_ALIAS = defineRule({
	meta: {
		type: 'suggestion',
		docs: {
			description:
				'Use a stable local binding directly instead of copying it to another name.',
		},
		messages: {
			alias: 'Use `{{source}}` directly instead of introducing `{{alias}}`. Preserve any public property names.',
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		const bindings = new BindingIndex(sourceCode);
		return {
			VariableDeclarator(node) {
				const { init, id } = node;
				if (
					init?.type !== 'Identifier' ||
					id.type !== 'Identifier' ||
					hasNode(id.typeAnnotation)
				) {
					return;
				}

				const binding = constReads(sourceCode, node);
				if (binding === null || binding.exported) return;

				const source = bindings.resolve(init);
				if (source === null || binding.variable === source) return;

				const definition = unwrittenDefinition(source);
				if (definition === null) return;

				// A later declaration may still be uninitialized. A var binding can change on each loop iteration.
				if (
					definition.node.type === 'VariableDeclarator' &&
					(definition.node.range[1] > init.range[0] ||
						(definition.node.parent.type === 'VariableDeclaration' &&
							definition.node.parent.kind === 'var'))
				) {
					return;
				}

				const { variable, reads } = binding;
				if (
					variable.defs.length !== 1 ||
					variable.scope.through.some(({ identifier }) => identifier.name === 'eval')
				) {
					return;
				}
				if (!reads.every(reference => canSubstitute(reference, source, node.range[1]))) {
					return;
				}

				context.report({
					node: id,
					messageId: 'alias',
					data: { alias: id.name, source: init.name },
				});
			},
		};
	},
});

function canSubstitute(reference: Reference, source: Variable, end: number) {
	const { identifier, from } = reference;
	if (identifier.range[0] < end || !isValueUse(reference) || reference.isWrite()) return false;
	if (findVariable(from, source.name) !== source) return false;

	const { parent } = identifier;
	return (
		parent.type !== 'ExportSpecifier' &&
		!parent.type.startsWith('Svelte') &&
		(!parent.type.startsWith('JSX') || parent.type === 'JSXExpressionContainer')
	);
}
