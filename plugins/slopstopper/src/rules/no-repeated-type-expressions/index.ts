import { defineRule, type ESTree, type SourceCode } from '@oxlint/plugins';

import { hasNode } from '#ast/has-node.ts';
import { isWithin } from '#ast/ranges.ts';
import { tokenKey } from '#ast/token-key.ts';

export const NO_REPEATED_TYPE_EXPRESSIONS = defineRule({
	meta: {
		type: 'suggestion',
		docs: { description: 'Name repeated derived types within a declaration.' },
		messages: { report: 'Name this repeated type expression once and reuse the name.' },
		schema: [],
	},

	create(context) {
		const { sourceCode } = context;
		const branches = new Branches(sourceCode);
		const seen = new WeakMap<ESTree.Node, Map<string, ESTree.TSType | null>>();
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
				keys = new Map<string, ESTree.TSType | null>();
				seen.set(owner, keys);
			}

			const key = tokenKey(sourceCode, node);
			const first = keys.get(key);
			if (typeof first === 'undefined') {
				keys.set(key, node);
				return;
			}

			// Visit outer types first so a repeated `Box<keyof T>` gets one diagnostic.
			duplicates.add(node);
			if (first === null) return;

			const duplicate = branches.duplicate(first, node, owner);
			if (duplicate !== null) {
				duplicates.add(duplicate);
				return;
			}

			keys.set(key, null);
			context.report({ node, messageId: 'report' });
		}
	},
});

/** Compare only siblings in the union or intersection that first joins the two matching expressions. */
class Branches {
	readonly #sourceCode: SourceCode;
	readonly #keys = new WeakMap<ESTree.Node, string>();

	constructor(sourceCode: SourceCode) {
		this.#sourceCode = sourceCode;
	}

	duplicate(first: ESTree.Node, node: ESTree.Node, owner: ESTree.Node) {
		for (let { parent } = node; parent !== null && parent !== owner; { parent } = parent) {
			if (!isWithin(first.range, parent.range)) continue;

			// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only union and intersection constituents can be duplicates here.
			switch (parent.type) {
				case 'TSUnionType':
				case 'TSIntersectionType': {
					const left = branch(first, parent);
					const right = branch(node, parent);
					return this.#key(left) === this.#key(right) ? right : null;
				}
				default:
					return null;
			}
		}

		return null;
	}

	#key(node: ESTree.Node) {
		let key = this.#keys.get(node);
		if (typeof key === 'undefined') {
			key = tokenKey(this.#sourceCode, node);
			this.#keys.set(node, key);
		}

		return key;
	}
}

/** Flatten nested uses of the same operator. */
function branch(node: ESTree.Node, operator: ESTree.TSUnionType | ESTree.TSIntersectionType) {
	let result = node;
	for (let child = node; child !== operator && child.parent !== null; child = child.parent) {
		if (child.type !== operator.type) result = child;
	}

	return result;
}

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
