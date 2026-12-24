import type { ESTree, SourceCode, Variable } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import {
	BindingIndex,
	firstConstInitializer,
	isBuiltinConstructor,
	isNeverReassigned,
} from '#ast/bindings.ts';
import { unwrap } from '#ast/discriminant.ts';
import { hasNode } from '#ast/has-node.ts';
import {
	isArrayFactory,
	isArrayTypeName,
	methodTarget,
	arrayMethodResult,
} from '#ast/known-arrays.ts';
import { propertyName } from '#ast/property-keys.ts';
import {
	expandReference,
	globalTypeName,
	fullyExpanded,
	type ResolvedType,
	within,
	written,
} from '#ast/type-aliases.ts';
import { typeAtLocation, type TypeServices, unionMembers } from '#type-services.ts';

/** Once the fixed prefix of a variadic tuple has been consumed, its tail is an ordinary array. */
interface Tuple {
	readonly restStart: number | null;
}

const FIXED: Tuple = { restStart: null };
type Shape = Tuple | 'array' | 'string' | 'nullish' | null;

/** Syntax-only evidence for array receivers and string split calls. One index per linted file. */
export class LocalValues {
	readonly #bindings: BindingIndex;
	readonly #aliases = new Map<ESTree.TSTypeAliasDeclaration | ResolvedType, Shape>();
	readonly #annotations = new Map<Variable, ResolvedType | null>();
	readonly #properties = new Map<ESTree.TSTypeLiteral, Map<string, ESTree.TSType | null>>();
	readonly #shapes = new Map<Variable, Shape>();

	constructor(source: SourceCode | BindingIndex) {
		this.#bindings = source instanceof BindingIndex ? source : new BindingIndex(source);
	}

	/** A property whose locally written object type gives it a tuple contract. */
	isTupleMember(node: ESTree.MemberExpression) {
		const annotation = this.#memberAnnotation(node);
		if (annotation === null) return false;

		const shape = this.#annotation(annotation);
		return shape !== null && typeof shape === 'object';
	}

	shape(node: ESTree.Expression | ESTree.ArrayPattern): Shape {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only expressions with local evidence count.
		switch (node.type) {
			case 'ArrayPattern': {
				const annotation = node.typeAnnotation ?? null;
				if (annotation !== null) {
					return this.#annotation(written(annotation.typeAnnotation));
				}

				const { parent } = node;
				// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only direct sources give local evidence.
				switch (parent.type) {
					case 'AssignmentPattern':
						return this.shape(parent.right);
					case 'VariableDeclarator':
						return parent.init === null ? null : this.shape(parent.init);
					default:
						return null;
				}
			}
			case 'ArrayExpression':
				return 'array';
			case 'TemplateLiteral':
				return 'string';
			case 'Literal':
				return typeof node.value === 'string' ? 'string' : null;
			case 'TSNonNullExpression':
			case 'ChainExpression':
				return this.shape(node.expression);
			case 'TSSatisfiesExpression': {
				const shape = this.#annotation(written(node.typeAnnotation));
				return typeof shape === 'object' && shape !== null
					? shape
					: this.shape(node.expression);
			}
			case 'TSAsExpression':
			case 'TSTypeAssertion': {
				const { typeAnnotation } = node;
				if (
					typeAnnotation.type !== 'TSTypeReference' ||
					typeAnnotation.typeName.type !== 'Identifier' ||
					typeAnnotation.typeName.name !== 'const'
				) {
					return this.#annotation(written(typeAnnotation));
				}

				const value = unwrap(node.expression);
				if (value.type !== 'ArrayExpression') return this.shape(value);

				const tail = value.elements.at(-1);
				return tail?.type === 'SpreadElement' && this.shape(tail.argument) === 'array'
					? variadic(value.elements.length - 1)
					: FIXED;
			}
			case 'NewExpression':
				return this.#global(node.callee, 'Array') ? 'array' : null;
			case 'CallExpression':
				return this.#call(node);
			case 'Identifier': {
				const variable = this.#bindings.resolve(node);
				if (variable === null) return null;

				const cached = this.#shapes.get(variable);
				if (typeof cached !== 'undefined') return cached;

				// An alias cycle supplies no evidence.
				this.#shapes.set(variable, null);
				const shape = this.#binding(variable);
				this.#shapes.set(variable, shape);
				return shape;
			}
			default:
				return null;
		}
	}

	#call({ callee }: ESTree.CallExpression) {
		if (this.#global(callee, 'Array')) return 'array';

		const target = methodTarget(callee);
		if (target === null) return null;

		const { name, object } = target;
		if (isArrayFactory(name) && this.#global(object, 'Array')) return 'array';
		switch (name) {
			case 'keys':
			case 'values':
			case 'entries':
			case 'getOwnPropertyNames':
			case 'getOwnPropertySymbols':
				return this.#global(object, 'Object') ? 'array' : null;
			default:
				break;
		}

		switch (arrayMethodResult(name)) {
			case 'split':
				return this.shape(object) === 'string' ? 'array' : null;
			case 'self': {
				const receiver = this.shape(object);
				return isList(receiver) ? receiver : null;
			}
			case 'copy':
			case 'splice':
				return isList(this.shape(object)) ? 'array' : null;
			case 'iterator':
			case null:
				return null;
		}
	}

	#global(expression: ESTree.Expression, name: string) {
		const node = unwrap(expression);
		if (node.type !== 'Identifier' || node.name !== name) return false;

		const variable = this.#bindings.resolve(node);
		return variable?.scope.type === 'global' && variable.defs.length === 0;
	}

	#binding(variable: Variable): Shape {
		const definition = onlyElement(variable.defs);
		if (definition === null) return null;

		const { node } = definition;

		if (!isNeverReassigned(variable)) return null;

		const identifier = onlyElement(variable.identifiers);
		if (identifier === null) return null;

		const { parent } = identifier;

		if (
			node.type === 'VariableDeclarator' &&
			node.parent.type === 'VariableDeclaration' &&
			node.parent.parent.type === 'ForOfStatement' &&
			node.parent.parent.left === node.parent
		) {
			return this.#mapEntry(node.parent.parent.right, identifier);
		}

		if (parent.type !== 'RestElement' || parent.parent.type === 'ObjectPattern') {
			const annotation = identifier.typeAnnotation ?? null;
			if (annotation !== null) return this.#annotation(written(annotation.typeAnnotation));
			return node.type === 'VariableDeclarator' &&
				node.id === identifier &&
				node.init !== null
				? this.shape(node.init)
				: null;
		}

		const annotation = parent.typeAnnotation ?? null;
		if (annotation !== null) return this.#annotation(written(annotation.typeAnnotation));

		const pattern = parent.parent;
		if (pattern.type !== 'ArrayPattern') return 'array';

		const declared = pattern.typeAnnotation ?? null;
		let source: Shape = null;
		if (declared !== null) {
			source = this.#annotation(written(declared.typeAnnotation));
		} else if (
			node.type === 'VariableDeclarator' &&
			node.id === pattern &&
			node.init !== null
		) {
			source = this.shape(node.init);
		}
		if (typeof source !== 'object' || source === null) return 'array';

		const { restStart } = source;
		return restStart === null ? FIXED : variadic(restStart - (pattern.elements.length - 1));
	}

	/** A map yields fixed key/value pairs. A destructured binding takes its own type argument. */
	#mapEntry(source: ESTree.Expression, identifier: ESTree.BindingIdentifier): Shape {
		const { sourceCode } = this.#bindings;
		const annotation = this.#memberAnnotation(source);
		let args: readonly ESTree.TSType[] | undefined;
		if (annotation === null) {
			const init = source.type === 'Identifier' ? this.constant(source) : source;
			if (
				init?.type !== 'NewExpression' ||
				!isBuiltinConstructor(sourceCode, init.callee, 'Map')
			) {
				return null;
			}
			args = init.typeArguments?.params;
		} else {
			const { type } = fullyExpanded(sourceCode, annotation);
			if (type.type !== 'TSTypeReference') return null;
			switch (globalTypeName(sourceCode, type)) {
				case null:
					return null;
				case 'Map':
				case 'ReadonlyMap':
					args = type.typeArguments?.params;
					break;
				default:
					return null;
			}
		}

		const { parent } = identifier;
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only direct map entries and their key or value bindings carry evidence.
		switch (parent.type) {
			case 'VariableDeclarator':
				return FIXED;
			case 'ArrayPattern': {
				if (parent.parent.type !== 'VariableDeclarator') return null;

				const elements: readonly (ESTree.Node | null)[] = parent.elements;
				const position = elements.indexOf(identifier);
				const argument = args?.[position];
				return typeof argument === 'undefined' ? null : this.#annotation(written(argument));
			}
			default:
				return null;
		}
	}

	constant(key: ESTree.IdentifierReference) {
		const variable = this.#bindings.resolve(key);
		return variable === null ? null : firstConstInitializer(variable);
	}

	#memberAnnotation(node: ESTree.Expression): ResolvedType | null {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only names and static property paths carry these annotations.
		switch (node.type) {
			case 'Identifier': {
				const variable = this.#bindings.resolve(node);
				if (variable === null) return null;

				const cached = this.#annotations.get(variable);
				if (typeof cached !== 'undefined') return cached;

				const identifier = onlyElement(variable.identifiers);
				const annotation = identifier?.typeAnnotation ?? null;
				const result =
					annotation === null || !isNeverReassigned(variable)
						? null
						: fullyExpanded(
								this.#bindings.sourceCode,
								written(annotation.typeAnnotation),
							);
				this.#annotations.set(variable, result);
				return result;
			}
			case 'MemberExpression':
				return node.optional ? null : this.#propertyAnnotation(node);
			default:
				return null;
		}
	}

	#propertyAnnotation({ object, property, computed }: ESTree.MemberExpression) {
		const key = propertyName(property, computed);
		if (key === null) return null;

		const base = this.#memberAnnotation(object);
		if (base === null) return null;

		const resolved =
			object.type === 'Identifier' ? base : fullyExpanded(this.#bindings.sourceCode, base);
		const { type } = resolved;
		if (type.type !== 'TSTypeLiteral') return null;

		let properties = this.#properties.get(type);
		if (typeof properties === 'undefined') {
			properties = new Map<string, ESTree.TSType | null>();
			for (const member of type.members) {
				if (member.type !== 'TSPropertySignature') continue;

				const name = propertyName(member.key, member.computed);
				if (name !== null && !properties.has(name)) {
					properties.set(name, member.typeAnnotation?.typeAnnotation ?? null);
				}
			}
			this.#properties.set(type, properties);
		}

		const annotation = properties.get(key) ?? null;
		return annotation === null ? null : within(resolved, annotation);
	}

	#annotation(resolved: ResolvedType): Shape {
		const { type } = resolved;
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Other annotations do not establish a receiver or key.
		switch (type.type) {
			case 'TSStringKeyword':
				return 'string';

			case 'TSNullKeyword':
			case 'TSUndefinedKeyword':
				return 'nullish';
			case 'TSArrayType':
				return 'array';
			case 'TSTupleType': {
				const tail = type.elementTypes.at(-1);
				if (tail?.type !== 'TSRestType') return FIXED;

				const { typeAnnotation } = tail;
				const rest =
					typeAnnotation.type === 'TSNamedTupleMember'
						? typeAnnotation.elementType
						: typeAnnotation;
				// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only plain types can describe an array tail.
				switch (rest.type) {
					case 'TSOptionalType':
					case 'TSRestType':
						return FIXED;
					default:
						return this.#annotation(within(resolved, rest)) === 'array'
							? variadic(type.elementTypes.length - 1)
							: FIXED;
				}
			}
			case 'TSTypeOperator':
				return type.operator === 'readonly'
					? this.#annotation(within(resolved, type.typeAnnotation))
					: null;
			case 'TSTypeReference': {
				const { typeName } = type;
				if (typeName.type !== 'Identifier') return null;

				const variable = this.#bindings.resolve(typeName);
				if (variable === null || variable.defs.length === 0) {
					return isArrayTypeName(typeName.name) ? 'array' : null;
				}

				const definition = onlyElement(variable.defs);
				const declaration = definition?.node ?? null;
				const kind = declaration?.type;
				if (kind === 'TSTypeAliasDeclaration' && !hasNode(declaration.typeParameters)) {
					return this.#cached(declaration);
				}

				const next = expandReference(resolved, type, declaration);
				if (typeof next === 'string') return null;
				return kind === 'TSTypeParameter' ? this.#cached(next) : this.#annotation(next);
			}
			case 'TSUnionType': {
				let shape: Shape = 'nullish';
				for (const member of type.types) {
					const part = this.#annotation(within(resolved, member));
					if (part === 'nullish') continue;
					if (!isList(part)) return null;
					if (shape === 'array') continue;
					// The earliest open tail determines when a rest binding can be an ordinary array.
					if (
						shape === 'nullish' ||
						part === 'array' ||
						(part.restStart !== null &&
							(shape.restStart === null || part.restStart < shape.restStart))
					) {
						shape = part;
					}
				}
				return shape;
			}
			default:
				return null;
		}
	}

	/** A non-generic alias has one meaning. A substituted argument carries its own expansion context. */
	#cached(key: ESTree.TSTypeAliasDeclaration | ResolvedType): Shape {
		const cached = this.#aliases.get(key);
		if (typeof cached !== 'undefined') return cached;
		this.#aliases.set(key, null);
		const shape = this.#annotation('typeAnnotation' in key ? written(key.typeAnnotation) : key);
		this.#aliases.set(key, shape);
		return shape;
	}
}

function variadic(restStart: number) {
	return restStart <= 0 ? 'array' : { restStart };
}

/** The checker sees contextual tuples, narrowed unions, members, and call results that syntax cannot resolve. */
export function arrayKind(
	services: TypeServices | LocalValues,
	object: ESTree.Expression | ESTree.ArrayPattern,
) {
	if (services instanceof LocalValues) {
		const shape = services.shape(object);
		if (!isList(shape)) return null;
		return shape === 'array' ? 'array' : 'tuple';
	}

	// A binding pattern contextually types a bare array literal as a tuple even without a tuple contract.
	if (
		object.type === 'ArrayPattern' &&
		!hasNode(object.typeAnnotation) &&
		object.parent.type === 'VariableDeclarator' &&
		object.parent.init?.type === 'ArrayExpression'
	) {
		return 'array';
	}

	const type = typeAtLocation(services, object);
	if (type === null) return null;

	const { checker } = services;
	const constraint = checker.getBaseConstraintOfType(type) ?? type;
	let kind: 'array' | 'tuple' | null = null;
	for (const member of unionMembers(checker.getNonNullableType(constraint))) {
		if (checker.isArrayType(member)) kind = 'array';
		else if (checker.isTupleType(member)) kind ??= 'tuple';
		else return null;
	}
	return kind;
}

function isList(shape: Shape) {
	return shape === 'array' || (typeof shape === 'object' && shape !== null);
}
