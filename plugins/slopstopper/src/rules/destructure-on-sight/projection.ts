import type { ESTree, Reference, SourceCode, Variable } from '@oxlint/plugins';

import { findVariable } from '#ast/bindings.ts';
import { unwrap } from '#ast/discriminant.ts';
import { dropsComment } from '#ast/ranges.ts';

type Pattern = ESTree.ArrayPattern | ESTree.ObjectPattern;

/** A `const` pattern that immediately extracts fields from a binding. */
export interface Projection {
	declaration: ESTree.VariableDeclaration;
	pattern: Pattern;
	variables: readonly Variable[];
}

export function earlyProjection(
	sourceCode: SourceCode,
	identifier: Reference['identifier'],
	site: ESTree.BlockStatement | ESTree.VariableDeclaration,
	binding: ESTree.BindingIdentifier,
) {
	const node = identifier.parent;
	if (node.type !== 'VariableDeclarator' || node.init !== identifier) return null;

	const { id, parent } = node;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only object and array patterns project the initializer.
	switch (id.type) {
		case 'ObjectPattern':
		case 'ArrayPattern':
			break;
		default:
			return null;
	}
	if (
		parent.type !== 'VariableDeclaration' ||
		parent.kind !== 'const' ||
		parent.declarations.length !== 1
	) {
		return null;
	}

	if (site.type === 'VariableDeclaration') {
		if (site.parent !== parent.parent || site.declarations.length !== 1) return null;

		const previous = sourceCode.getTokenBefore(parent);
		if (previous?.range[1] !== site.range[1] || !canNest(binding)) return null;
	} else {
		const first = site.body.find(
			statement => !('directive' in statement) || typeof statement.directive !== 'string',
		);
		if (first !== parent) return null;
	}

	const variables = sourceCode.getDeclaredVariables(node);
	return variables.length > 0
		? ({ declaration: parent, pattern: id, variables } satisfies Projection)
		: null;
}

/** Later getters and iterator cleanup must finish before reading the nested fields. */
function canNest({ parent }: ESTree.Node): boolean {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only trailing object properties can lead to the declaration.
	switch (parent?.type) {
		case 'Property': {
			const pattern = parent.parent;
			return (
				pattern.type === 'ObjectPattern' &&
				pattern.properties.at(-1) === parent &&
				canNest(pattern)
			);
		}
		case 'VariableDeclarator':
			break;
		default:
			return false;
	}

	// An annotated binding may be narrower at the next statement.
	const {
		init,
		id: { typeAnnotation },
	} = parent;
	return (
		init !== null &&
		(typeof typeAnnotation === 'undefined' || typeAnnotation === null) &&
		canNestInitializer(init)
	);
}

/** Patterns can change literal inference through generic calls and remove inferred function names. */
function canNestInitializer(expression: ESTree.Expression): boolean {
	const value = unwrap(expression);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Limit suggestions to existing values and simple calls.
	switch (value.type) {
		case 'Identifier':
		case 'MemberExpression':
		case 'Literal':
			return true;
		case 'AwaitExpression':
			return canNestInitializer(value.argument);
		case 'CallExpression':
		case 'NewExpression':
			return value.arguments.every(
				argument => argument.type !== 'SpreadElement' && canNestInitializer(argument),
			);
		default:
			return false;
	}
}

/** Separate object patterns can share a binding. Separate tuple reads can consume an iterator twice. */
export function hasConsecutivePatterns(
	{ declaration, pattern }: Projection,
	references: readonly Reference[],
) {
	const { parent } = declaration;
	if (pattern.type !== 'ObjectPattern' || parent.type !== 'BlockStatement') return false;

	const start = parent.body.indexOf(declaration) + 1;
	return references.every(({ identifier }, index) => {
		const statement = parent.body[start + index];
		if (statement?.type !== 'VariableDeclaration' || statement.kind !== 'const') return false;

		const [next] = statement.declarations;
		return (
			statement.declarations.length === 1 &&
			next?.init === identifier &&
			next.id.type === 'ObjectPattern'
		);
	});
}

/** Whether the reference merely packages the whole value alongside projected fields in a directly pushed record. */
export function isProjectedOutput({ identifier, from }: Reference, { variables }: Projection) {
	const property = identifier.parent;
	if (property.type !== 'Property' || !property.shorthand || property.value !== identifier) {
		return false;
	}

	const record = property.parent;
	if (record.type !== 'ObjectExpression') return false;

	const call = record.parent;
	if (
		call.type !== 'CallExpression' ||
		call.optional ||
		call.arguments.length !== 1 ||
		call.parent.type !== 'ExpressionStatement'
	) {
		return false;
	}

	const { callee } = call;
	return (
		callee.type === 'MemberExpression' &&
		!callee.optional &&
		!callee.computed &&
		callee.object.type === 'Identifier' &&
		callee.property.type === 'Identifier' &&
		callee.property.name === 'push' &&
		record.properties.some(entry => {
			if (entry.type !== 'Property' || entry.value.type !== 'Identifier') return false;

			const local = findVariable(from, entry.value.name);
			return local !== null && variables.includes(local);
		})
	);
}

/** Whether moving the pattern can preserve its binding and evaluation order without rewriting its internals. */
export function canMoveProjection(sourceCode: SourceCode, { declaration, pattern }: Projection) {
	return (
		(typeof pattern.typeAnnotation === 'undefined' || pattern.typeAnnotation === null) &&
		isPlainBinding(pattern) &&
		!dropsComment(sourceCode, { range: declaration.range, kept: [pattern.range] })
	);
}

function isPlainBinding(pattern: ESTree.Node): boolean {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only identifiers and patterns without defaults, computed keys, or rest bindings can move.
	switch (pattern.type) {
		case 'Identifier':
			return true;
		case 'ArrayPattern':
			return pattern.elements.every(element => element === null || isPlainBinding(element));
		case 'ObjectPattern':
			return pattern.properties.every(
				property =>
					property.type === 'Property' &&
					!property.computed &&
					isPlainBinding(property.value),
			);
		default:
			return false;
	}
}

/** The local to reuse when a property is already destructured directly into a name. */
export function projectedLocal({ pattern, variables }: Projection, name: string) {
	if (pattern.type !== 'ObjectPattern') return null;
	for (const property of pattern.properties) {
		if (
			property.type !== 'Property' ||
			property.key.type !== 'Identifier' ||
			property.key.name !== name ||
			property.value.type !== 'Identifier'
		) {
			continue;
		}

		const { name: local } = property.value;
		return variables.find(variable => variable.name === local) ?? null;
	}
	return null;
}
