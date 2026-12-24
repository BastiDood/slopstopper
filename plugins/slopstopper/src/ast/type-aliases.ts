import type { ESTree, SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { onlyDefinition, resolvedVariable } from '#ast/bindings.ts';

/** The type arguments that the type parameters of expanded aliases stand for, each in the context where it is written. */
type Substitutions = ReadonlyMap<ESTree.TSTypeParameter, ResolvedType>;

/**
 * A type in the context of the alias expansions that led to it: the type arguments of the expanded aliases, and the
 * aliases themselves, which do not expand again, so that a recursive alias ends. The expansion of an alias substitutes
 * every type parameter of the alias (see `aliasExpansion`), so an alias without type parameters expands without
 * substitutions.
 */
export interface ResolvedType {
	type: ESTree.TSType;
	substitutions: Substitutions;
	expanding: ReadonlySet<ESTree.TSTypeAliasDeclaration>;
}

/** The substitutions outside any alias expansion, shared by every such type. */
const NO_SUBSTITUTIONS: Substitutions = new Map<ESTree.TSTypeParameter, ResolvedType>();

/** The aliases that expand outside any alias expansion, shared by every such type. */
const NO_EXPANSIONS: ReadonlySet<ESTree.TSTypeAliasDeclaration> =
	new Set<ESTree.TSTypeAliasDeclaration>();

/** A type as written, outside any alias expansion. */
export function written(type: ESTree.TSType) {
	return {
		type,
		substitutions: NO_SUBSTITUTIONS,
		expanding: NO_EXPANSIONS,
	} satisfies ResolvedType;
}

/** Only top-level `unknown` absorbs a union. `Promise<unknown>` remains a promise. */
export function includesUnknown(sourceCode: SourceCode, target: ResolvedType) {
	return someUnionMember(sourceCode, target, ({ type }) => type.type === 'TSUnknownKeyword');
}

/** Walk a union as a graph. Non-generic aliases share a body, while generic uses may bind different arguments. */
export function someUnionMember(
	sourceCode: SourceCode,
	root: ResolvedType,
	matches: (member: ResolvedType) => boolean,
) {
	const visited = new TypeVisits(sourceCode);

	return visit(root);

	function visit(input: ResolvedType): boolean {
		const resolved = fullyExpanded(sourceCode, input);
		const { type, substitutions } = resolved;
		if (type.type !== 'TSUnionType') return matches(resolved);
		if (visited.hasSeen(type, substitutions)) return false;
		for (const child of type.types) {
			if (visit(within(resolved, child))) return true;
		}

		return false;
	}
}

/** Remember the last arguments for each shared node. A different instantiation must be checked again. */
export class TypeVisits {
	readonly #sourceCode: SourceCode;
	readonly #seen = new Map<ESTree.TSType, Substitutions>();
	readonly #origins = new Map<ResolvedType, ResolvedType>();

	constructor(sourceCode: SourceCode) {
		this.#sourceCode = sourceCode;
	}

	hasSeen(type: ESTree.TSType, substitutions: Substitutions) {
		const previous = this.#seen.get(type);
		if (previous === substitutions) return true;
		if (typeof previous !== 'undefined' && this.#sameArguments(previous, substitutions)) {
			return true;
		}

		this.#seen.set(type, substitutions);
		return false;
	}

	#sameArguments(previous: Substitutions, current: Substitutions) {
		if (previous.size !== current.size) return false;

		for (const [parameter, value] of current) {
			const earlier = previous.get(parameter);
			if (typeof earlier === 'undefined' || this.#origin(earlier) !== this.#origin(value)) {
				return false;
			}
		}

		return true;
	}

	/** Follow forwarded type parameters only. The same argument node can have different enclosing substitutions. */
	#origin(argument: ResolvedType): ResolvedType {
		const { type, substitutions } = argument;
		if (
			substitutions.size === 0 ||
			type.type !== 'TSTypeReference' ||
			type.typeName.type !== 'Identifier'
		) {
			return argument;
		}

		const cached = this.#origins.get(argument);
		if (typeof cached !== 'undefined') return cached;

		const declaration = typeDeclaration(this.#sourceCode, type.typeName);
		if (declaration?.type !== 'TSTypeParameter') return argument;

		const next = substitutions.get(declaration);
		if (typeof next === 'undefined') return argument;

		const origin = this.#origin(next);
		this.#origins.set(argument, origin);
		return origin;
	}
}

/** The type that a resolved type expands to once no alias or type parameter is left to expand (see `expand`). */
export function fullyExpanded(sourceCode: SourceCode, resolved: ResolvedType) {
	let current = resolved;
	while (true) {
		const next = expand(sourceCode, current);
		if (next === null) return current;
		current = next;
	}
}

/**
 * Expands a type reference by one step, following the scope of its name. A type parameter with a type argument becomes
 * that argument in its own context. A same-file type alias that is not already expanding becomes its type, with its
 * type parameters bound to the reference's type arguments or to their defaults. Returns `null` for any other type, and
 * for an alias reference that leaves a type parameter without an argument or a default. A type as written (see
 * `written`) has no type arguments to substitute, so only an alias reference expands.
 */
export function expand(sourceCode: SourceCode, resolved: ResolvedType) {
	const { type } = resolved;
	if (type.type !== 'TSTypeReference' || type.typeName.type !== 'Identifier') return null;

	const next = expandReference(resolved, type, typeDeclaration(sourceCode, type.typeName));
	return typeof next === 'string' ? null : next;
}

/** An expanded type, a free parameter or incomplete expansion, or a name outside the alias chain. */
export type Expansion = ResolvedType | 'open' | 'external';

/** Expand a known declaration, distinguishing free parameters and recursive aliases from other names. */
export function expandReference(
	resolved: ResolvedType,
	type: ESTree.TSTypeReference,
	declaration: ESTree.Node | null,
): Expansion {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only type parameters and aliases expand, so `default` covers every other declaration.
	switch (declaration?.type) {
		case 'TSTypeParameter':
			return resolved.substitutions.get(declaration) ?? 'open';
		case 'TSTypeAliasDeclaration':
			return resolved.expanding.has(declaration)
				? 'open'
				: (aliasExpansion(declaration, resolved, type) ?? 'open');
		default:
			return 'external';
	}
}

/**
 * The node that declares the only definition of a type name, such as a type alias, an interface, or a type parameter,
 * or `null` when the name is unresolved, global, or declared more than once, as merged interfaces are.
 */
export function typeDeclaration(sourceCode: SourceCode, name: ESTree.IdentifierReference) {
	const definition = onlyDefinition(sourceCode, name);
	return definition === null ? null : definition.node;
}

/**
 * The type of an alias with its type parameters bound. An explicit type argument keeps the context of the reference,
 * and a default takes the context of the alias with the type parameters before it.
 */
function aliasExpansion(
	alias: ESTree.TSTypeAliasDeclaration,
	reference: ResolvedType,
	{ typeArguments }: ESTree.TSTypeReference,
) {
	const expanding = new Set(reference.expanding).add(alias);
	const parameters = alias.typeParameters?.params;
	if (typeof parameters === 'undefined') {
		return {
			type: alias.typeAnnotation,
			substitutions: NO_SUBSTITUTIONS,
			expanding,
		} satisfies ResolvedType;
	}

	const substitutions = new Map<ESTree.TSTypeParameter, ResolvedType>();
	for (const [index, parameter] of parameters.entries()) {
		const argument = typeArguments?.params[index];
		const fallback = parameter.default ?? null;
		if (typeof argument !== 'undefined') {
			substitutions.set(parameter, within(reference, argument));
		} else if (fallback === null) {
			return null;
		} else {
			substitutions.set(parameter, {
				type: fallback,
				substitutions: new Map(substitutions),
				expanding,
			});
		}
	}

	return { type: alias.typeAnnotation, substitutions, expanding } satisfies ResolvedType;
}

/** A child type of a resolved type, in the same context. */
export function within({ substitutions, expanding }: ResolvedType, type: ESTree.TSType) {
	return { type, substitutions, expanding } satisfies ResolvedType;
}

/**
 * The name of the global type that a reference names, such as `Record` or `Promise`, when no binding of the file shadows
 * it, or `null` for any other reference. A linter may resolve a global to a variable without definitions.
 */
export function globalTypeName(sourceCode: SourceCode, { typeName }: ESTree.TSTypeReference) {
	if (typeName.type !== 'Identifier') return null;

	const variable = resolvedVariable(sourceCode, typeName);
	return variable === null || variable.defs.length === 0 ? typeName.name : null;
}

/**
 * The type argument of a reference to a global `Readonly`, `Partial`, `Required`, or `NonNullable`, given the global
 * name that the reference names (see `globalTypeName`), or `null` for any other reference.
 */
export function transparentArgument(
	globalName: string | null,
	{ typeArguments }: ESTree.TSTypeReference,
) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only the four transparent wrappers matter, so `default` covers `null` and every other name.
	switch (globalName) {
		case 'Readonly':
		case 'Partial':
		case 'Required':
		case 'NonNullable':
			return onlyElement(typeArguments?.params ?? []);

		default:
			return null;
	}
}
