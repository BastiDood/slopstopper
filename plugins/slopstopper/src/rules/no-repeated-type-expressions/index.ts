import { defineRule, type ESTree } from '@oxlint/plugins';

import { hasNode } from '#ast/has-node.ts';
import { tokenKey } from '#ast/token-key.ts';

export const NO_REPEATED_TYPE_EXPRESSIONS = defineRule({
	meta: {
		type: 'suggestion',
		docs: { description: 'Name repeated derived types within a declaration.' },
		messages: { report: 'Name this repeated type expression once and reuse the name.' },
		schema: [],
	},
	create(context) {
		const seen = new WeakMap<ESTree.Node, Map<string, boolean>>();
		const duplicates = new WeakSet<ESTree.Node>();
		return {
			TSTypeOperator(node) {
				if (node.operator === 'keyof') check(node);
			},
			TSIndexedAccessType: check,
			TSTypeReference(node) {
				if (hasNode(node.typeArguments)) check(node);
			},
		};

		function check(node: ESTree.TSType) {
			const owner = ownerOf(node, duplicates);
			if (owner === null) return;

			let keys = seen.get(owner);
			if (typeof keys === 'undefined') {
				keys = new Map<string, boolean>();
				seen.set(owner, keys);
			}

			const key = tokenKey(context.sourceCode, node);
			const reported = keys.get(key);
			if (typeof reported === 'undefined') {
				keys.set(key, false);
				return;
			}
			// Visit outer types first so a repeated Box<keyof T> gets one diagnostic.
			duplicates.add(node);
			if (reported) return;
			keys.set(key, true);
			context.report({ node, messageId: 'report' });
		}
	},
});

/** Keep independent declarations and locally bound type parameters separate. */
function ownerOf(node: ESTree.TSType, duplicates: WeakSet<ESTree.Node>) {
	for (let { parent } = node; ; { parent } = parent) {
		if (duplicates.has(parent)) return null;
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only type owners and scope boundaries matter.
		switch (parent.type) {
			case 'TSTypeAnnotation':
				if (parent.parent.type === 'TSPropertySignature') break;
				return parent;
			case 'TSTypeAliasDeclaration':
			case 'TSInterfaceBody':
			case 'TSTypeLiteral':
			case 'TSFunctionType':
			case 'TSConstructorType':
			case 'TSMappedType':
				return parent;
			case 'TSConditionalType':
			case 'TSInferType':
			case 'TSTypeParameterDeclaration':
				return null;
			case 'TSUnionType':
			case 'TSIntersectionType':
				// Direct duplicates belong to typescript/no-duplicate-type-constituents.
				if (node.parent === parent) return null;
				break;
			case 'Program':
				return null;
		}
	}
}
