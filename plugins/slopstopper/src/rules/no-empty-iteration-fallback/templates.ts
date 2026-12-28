import type { CreateRule, ESTree, SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { findVariable } from '#ast/bindings.ts';
import type { OperandClaims } from '#ast/logical-operands.ts';
import { moduleExportName } from '#ast/names.ts';
import { isSvelteComponent } from '#ast/svelte.ts';

import { IterationChecker } from './iteration.ts';

export const NO_OPTIONAL_TEMPLATE_ITERATION = {
	meta: {
		type: 'suggestion',
		docs: {
			description:
				'Disallow implicit or defaulted optional lists in Solid and Svelte templates.',
		},
		messages: {
			solid: 'Guard `{{value}}` with `<Show>` before rendering the list. Use the narrowed callback value and guard any further optional links separately.',
			svelte: 'Guard `{{value}}` with `{#if}` before rendering the list. Check any further optional links separately.',
		},
		schema: [],
	},
	create(context, claims?: OperandClaims) {
		const { filename, sourceCode } = context;
		const checker = new IterationChecker(context, claims);
		return isSvelteComponent(filename)
			? {
					'SvelteEachBlock > .expression'(expression: ESTree.Expression) {
						checker.check(expression, 'svelte');
					},
				}
			: {
					JSXAttribute({ name, value, parent }) {
						if (name.name !== 'each' || value?.type !== 'JSXExpressionContainer') {
							return;
						}

						const { expression } = value;
						if (
							expression.type === 'JSXEmptyExpression' ||
							parent.type !== 'JSXOpeningElement'
						) {
							return;
						}

						if (isSolidIterationElement(sourceCode, parent.name)) {
							checker.check(expression, 'solid');
						}
					},
				};
	},
} satisfies CreateRule;

/** Whether the tag names a Solid iteration component, including an unbound canonical name in a Solid project. */
function isSolidIterationElement(sourceCode: SourceCode, name: ESTree.JSXElementName) {
	if (name.type === 'JSXNamespacedName') return false;

	const root = name.type === 'JSXMemberExpression' ? name.object : name;
	if (root.type !== 'JSXIdentifier') return false;

	const variable = findVariable(sourceCode.getScope(root), root.name);
	if (variable === null || variable.defs.length === 0) {
		return name.type === 'JSXIdentifier' && isSolidIterationName(name.name);
	}

	const definition = onlyElement(variable.defs);
	if (definition?.type !== 'ImportBinding') return false;

	const { node, parent } = definition;
	if (
		parent?.type !== 'ImportDeclaration' ||
		parent.importKind === 'type' ||
		parent.source.value !== 'solid-js'
	) {
		return false;
	}
	return name.type === 'JSXMemberExpression'
		? node.type === 'ImportNamespaceSpecifier' && isSolidIterationName(name.property.name)
		: node.type === 'ImportSpecifier' &&
				node.importKind !== 'type' &&
				isSolidIterationName(moduleExportName(node.imported));
}

function isSolidIterationName(name: string) {
	switch (name) {
		case 'For':
		case 'Index':
			return true;
		default:
			return false;
	}
}
