import type { ESTree, SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { assertDefined, AssertionError } from '#assert.ts';
import { BindingIndex } from '#ast/bindings.ts';
import { hasNode } from '#ast/has-node.ts';
import {
	expandReference,
	type Expansion,
	type ResolvedType,
	transparentArgument,
	within,
	written,
} from '#ast/type-aliases.ts';
import {
	isNeverOrTopType,
	type Type,
	typeAtLocation,
	type TypeChecker,
	type TypeServices,
	typeServicesOf,
} from '#type-services.ts';

/** A function, tuple, or mapped type needs an alias before it can appear in an extends clause. */
type Base = 'direct' | 'named' | 'invalid';

/** One file's object compositions, shared by the intersection and alias-literal rules. */
export class IntersectionIndex {
	readonly #results = new Map<ESTree.TSIntersectionType | string, Base>();
	readonly #bindings: BindingIndex;
	readonly #services: TypeServices | null;

	constructor(sourceCode: SourceCode) {
		this.#bindings = new BindingIndex(sourceCode);
		this.#services = typeServicesOf(sourceCode);
	}

	/** Whether the intersection owns a diagnostic, including any directly nested groups or literals. */
	covers(node: ESTree.Node) {
		return (
			node.type === 'TSIntersectionType' &&
			this.#intersection(node, written(node)) === 'direct'
		);
	}

	#intersection(node: ESTree.TSIntersectionType, resolved: ResolvedType): Base {
		// If the body works with free parameters, none of its bases needs a substitution.
		const writtenBase = this.#results.get(node);
		const generic = resolved.substitutions.size > 0;
		if (typeof writtenBase !== 'undefined' && (!generic || writtenBase !== 'invalid')) {
			return writtenBase;
		}

		const key = generic ? this.#key(node, resolved) : node;
		if (typeof key === 'string') {
			const known = this.#results.get(key);
			if (typeof known !== 'undefined') return known;
		}

		let result: Base = 'direct';
		for (const child of node.types) {
			const base = this.#member(within(resolved, child));
			if (base === 'invalid') {
				result = 'invalid';
				break;
			}
			if (base === 'named') result = 'named';
		}

		if (key !== null) this.#results.set(key, result);
		return result;
	}

	/**
	 * Forwarded parameters share their original argument. A compound argument with pending substitutions
	 * needs its enclosing context, so its source range alone cannot identify the instantiation.
	 */
	#key({ range }: ESTree.TSIntersectionType, { substitutions }: ResolvedType) {
		let key = range.join(':');
		for (let argument of substitutions.values()) {
			while (argument.substitutions.size > 0) {
				const { type } = argument;
				if (type.type !== 'TSTypeReference' || type.typeName.type !== 'Identifier') {
					return null;
				}

				const definition = this.#bindings.onlyDefinition(type.typeName);
				if (definition?.node.type !== 'TSTypeParameter') return null;

				const next = argument.substitutions.get(definition.node);
				if (typeof next === 'undefined') return null;
				argument = next;
			}
			key += `/${argument.type.range.join(':')}`;
		}
		return key;
	}

	/** Follow aliases one step at a time so a shared intersection reuses its result. */
	#member(member: ResolvedType): Base {
		const { type } = member;
		switch (type.type) {
			case 'TSParenthesizedType':
				throw new AssertionError('both parsers drop type parentheses');
			case 'TSIntersectionType':
				return this.#intersection(type, member);
			case 'TSTypeLiteral':
			case 'TSArrayType':
				return 'direct';
			case 'TSTypeOperator':
				return type.operator === 'readonly' && type.typeAnnotation.type === 'TSArrayType'
					? 'direct'
					: 'invalid';
			case 'TSImportType':
				return type.qualifier !== null && this.#external(type) ? 'direct' : 'invalid';
			case 'TSTypeReference':
				return this.#reference(member, type) ? 'direct' : 'invalid';
			case 'TSMappedType':
				return this.#openKeys(within(member, type.constraint)) ? 'invalid' : 'named';
			case 'TSConstructorType':
			case 'TSFunctionType':
			case 'TSTupleType':
				return 'named';
			case 'TSAnyKeyword':
			case 'TSBigIntKeyword':
			case 'TSBooleanKeyword':
			case 'TSIntrinsicKeyword':
			case 'TSNeverKeyword':
			case 'TSNullKeyword':
			case 'TSNumberKeyword':
			case 'TSObjectKeyword':
			case 'TSStringKeyword':
			case 'TSSymbolKeyword':
			case 'TSUndefinedKeyword':
			case 'TSUnknownKeyword':
			case 'TSVoidKeyword':
			case 'TSConditionalType':
			case 'TSIndexedAccessType':
			case 'TSInferType':
			case 'TSLiteralType':
			case 'TSNamedTupleMember':
			case 'TSTemplateLiteralType':
			case 'TSThisType':
			case 'TSTypePredicate':
			case 'TSTypeQuery':
			case 'TSUnionType':
			case 'TSJSDocNullableType':
			case 'TSJSDocNonNullableType':
			case 'TSJSDocUnknownType':
				return 'invalid';
		}
	}

	#reference(member: ResolvedType, reference: ESTree.TSTypeReference) {
		const next = this.#resolve(member, reference);
		if (next === 'open') return false;
		return next === 'external' || next.type.type === 'TSIndexedAccessType'
			? this.#external(reference)
			: this.#member(next) !== 'invalid';
	}

	/** Resolve one layer. A free parameter or a cycle cannot supply a fixed set of keys. */
	#resolve(member: ResolvedType, reference: ESTree.TSTypeReference): Expansion {
		const { typeName } = reference;
		if (typeName.type !== 'Identifier') return 'external';

		const variable = this.#bindings.resolve(typeName);
		if (variable !== null && variable.defs.length > 0) {
			const definition = onlyElement(variable.defs);
			return expandReference(member, reference, definition?.node ?? null);
		}

		const argument = keySource(typeName.name, reference);
		return argument !== null && this.#openKeys(within(member, argument)) ? 'open' : 'external';
	}

	/** A mapped type over a free parameter has no statically known members, even if it satisfies `object`. */
	#openKeys(member: ResolvedType): boolean {
		const { type } = member;
		if (type.type === 'TSTypeOperator' && type.operator === 'keyof') {
			return this.#openKeys(within(member, type.typeAnnotation));
		}
		if (type.type !== 'TSTypeReference') return false;

		const next = this.#resolve(member, type);
		return next === 'open' || (next !== 'external' && this.#openKeys(next));
	}

	/** Assume external names are extendable unless the checker rules them out. */
	#external(reference: ESTree.TSTypeReference | ESTree.TSImportType) {
		if (this.#services === null) return true;

		const base = typeAtLocation(this.#services, reference);
		return base === null || isObjectBase(this.#services.checker, base);
	}
}

/** The argument that supplies the keys of a built-in mapped type. */
function keySource(name: string, reference: ESTree.TSTypeReference) {
	if (!hasNode(reference.typeArguments)) return null;

	const [first, second, ...rest] = reference.typeArguments.params;
	if (rest.length > 0) return null;

	switch (name) {
		case 'Pick':
			return second ?? null;
		case 'Omit':
		case 'Record':
			return first ?? null;
		default:
			return transparentArgument(name, reference);
	}
}

/** A branded primitive can satisfy `object` as a whole, so check each base of a resolved intersection. */
function isObjectBase(checker: TypeChecker, type: Type): boolean {
	return type.isIntersection()
		? assertDefined(type.types).every(member => isObjectBase(checker, member))
		: !type.isUnion() &&
				!type.isTypeParameter() &&
				!isNeverOrTopType(checker, type) &&
				checker.isTypeAssignableTo(type, checker.getNonPrimitiveType());
}
