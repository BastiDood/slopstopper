import type { ESTree, Variable } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { LocalValues } from '#ast/array-values.ts';
import { type BindingIndex, unvisitedVariable, unwrittenDefinition } from '#ast/bindings.ts';
import { tableMember } from '#ast/case-list.ts';
import { unwrap } from '#ast/discriminant.ts';
import { methodTarget } from '#ast/known-arrays.ts';
import { writtenValueType } from '#ast/known-values.ts';
import { outermostUse } from '#ast/members.ts';
import { someUnionMember, written } from '#ast/type-aliases.ts';
import {
	isNeverOrTopType,
	typeAtLocation,
	type TypeServices,
	typeServicesOf,
	unionMembers,
} from '#type-services.ts';

import type { TableUse } from './uses.ts';

/** A character that takes two code units, which `charAt` and an index read one by one, or an unpaired half of one. */
const SURROGATE_REGEX = /[\p{Surrogate}\u{10000}-\u{10FFFF}]/u;

/**
 * What a membership test can search a string for: one `character`, or a value that can also be the `empty` string,
 * which `.includes` finds in every string and which equals no single-character case.
 */
type Evidence = 'character' | 'empty';

/**
 * The number of distinct characters in a string literal or a template literal without expressions. Returns `null` for
 * any other expression, for an empty string, and for a string with surrogates, whose code units are no characters.
 */
export function characterCount(node: ESTree.Expression) {
	const text = staticText(node);
	if (text === null || text === '' || SURROGATE_REGEX.test(text)) return null;

	const { size } = new Set(text);
	return size;
}

function staticText(node: ESTree.Expression) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only literals spell out a string.
	switch (node.type) {
		case 'Literal':
			return typeof node.value === 'string' ? node.value : null;
		case 'TemplateLiteral': {
			const quasi = onlyElement(node.quasis);
			return quasi === null ? null : quasi.value.cooked;
		}
		default:
			return null;
	}
}

/** Proves that the argument of a string search is a single character. One index per linted file. */
export class CharacterIndex {
	readonly #bindings: BindingIndex;
	readonly #locals: LocalValues;
	readonly #services: TypeServices | null;

	constructor(bindings: BindingIndex) {
		this.#bindings = bindings;
		this.#locals = new LocalValues(bindings);
		this.#services = typeServicesOf(bindings.sourceCode);
	}

	/** What a read of a string searches for, or `null` when it is no membership test of a single character. */
	searched(node: ESTree.Node, use: TableUse) {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Other uses read a position, a size, or a type.
		switch (use.kind) {
			case 'includes':
			case 'membership': {
				const member = tableMember(outermostUse(node));
				if (member === null) return null;

				const { call } = member;
				return call === null ? null : this.#evidence(call.argument, []);
			}
			default:
				return null;
		}
	}

	#evidence(expression: ESTree.Expression, visited: Variable[]): Evidence | null {
		const node = unwrap(expression);
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these expressions can read one character.
		switch (node.type) {
			case 'CallExpression': {
				const target = methodTarget(node.callee);
				if (target === null) break;

				// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only two methods read one character.
				switch (target.name) {
					// Only strings have `charAt`. Arrays have `at` too.
					case 'charAt':
						return 'empty';
					case 'at':
						if (this.#isString(target.object)) return 'character';
						break;
					default:
						break;
				}
				break;
			}
			case 'MemberExpression': {
				const { computed, property, object } = node;
				const named = property.type === 'Literal' && typeof property.value === 'string';
				if (computed && !named && this.#isString(object)) return 'character';
				break;
			}
			case 'Identifier': {
				const evidence = this.#bound(node, visited);
				if (evidence !== null) return evidence;
				break;
			}
			default:
				break;
		}
		return this.#literalType(expression);
	}

	/** A stable local name holds the character it was initialized with, or one that a `for...of` loop reads. */
	#bound(node: ESTree.IdentifierReference, visited: Variable[]) {
		const variable = unvisitedVariable(this.#bindings.sourceCode, visited, node);
		const definition = variable === null ? null : unwrittenDefinition(variable);
		if (definition === null) return null;

		const { node: declarator } = definition;
		if (declarator.type !== 'VariableDeclarator' || declarator.id.type !== 'Identifier') {
			return null;
		}
		if (declarator.init !== null) return this.#evidence(declarator.init, visited);

		const { parent: declaration } = declarator;
		const { parent: loop } = declaration;
		return loop?.type === 'ForOfStatement' &&
			loop.left === declaration &&
			this.#isString(loop.right)
			? 'character'
			: null;
	}

	#isString(expression: ESTree.Expression) {
		if (this.#services === null) return this.#locals.shape(expression) === 'string';

		const { checker } = this.#services;
		const type = typeAtLocation(this.#services, expression);
		if (type === null) return false;

		const present = checker.getNonNullableType(type);
		return (
			!isNeverOrTopType(checker, present) &&
			checker.isTypeAssignableTo(present, checker.getStringType())
		);
	}

	/**
	 * A union of single-character literals. One literal type alone names a constant, and a search for a constant, as in
	 * `TEXT.includes(COMMA)`, asks about the text instead of the character.
	 */
	#literalType(expression: ESTree.Expression) {
		const values = this.#literalValues(expression);
		if (values === null || values.size < 2) return null;
		for (const { length } of values) {
			if (length > 1) return null;
		}
		return values.has('') ? 'empty' : 'character';
	}

	/** The string literals of a union type, or `null` when it has any other member. */
	#literalValues(expression: ESTree.Expression) {
		const values = new Set<string>();
		if (this.#services !== null) {
			const type = typeAtLocation(this.#services, expression);
			if (type === null) return null;

			const constraint = this.#services.checker.getBaseConstraintOfType(type) ?? type;
			for (const { value } of unionMembers(constraint)) {
				if (typeof value !== 'string') return null;
				values.add(value);
			}
			return values;
		}

		const { sourceCode } = this.#bindings;
		const type = writtenValueType(sourceCode, expression);
		if (type === null) return null;

		const open = someUnionMember(sourceCode, written(type), ({ type }) => {
			if (type.type !== 'TSLiteralType') return true;

			const { literal } = type;
			if (literal.type !== 'Literal' || typeof literal.value !== 'string') return true;
			values.add(literal.value);
			return false;
		});
		return open ? null : values;
	}
}
