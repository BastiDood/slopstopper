import type { ESTree } from '@oxlint/plugins';

import { type BindingIndex, unwrittenDefinition } from '#ast/bindings.ts';
import { isOptionalParameter } from '#ast/parameters.ts';
import { fullyExpanded, within, written } from '#ast/type-aliases.ts';
import { isNeverOrTopType, type TypeServices, typeAtLocation } from '#type-services.ts';

/** Only a closed pair of undefined and one primitive makes the other arm the missing case. */
export function checksPresentType(
	bindings: BindingIndex,
	services: TypeServices | null,
	test: ESTree.Expression,
) {
	return (
		test.type === 'BinaryExpression' &&
		test.operator === '===' &&
		(isPresentType(bindings, services, test.left, test.right) ||
			isPresentType(bindings, services, test.right, test.left))
	);
}

export function isPresentType(
	bindings: BindingIndex,
	services: TypeServices | null,
	query: ESTree.Expression,
	label: ESTree.Expression,
) {
	if (
		query.type !== 'UnaryExpression' ||
		query.operator !== 'typeof' ||
		query.argument.type !== 'Identifier' ||
		label.type !== 'Literal'
	) {
		return false;
	}

	const { value } = label;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these primitive type labels have a matching check.
	switch (value) {
		case 'string':
		case 'number':
		case 'boolean':
			break;
		default:
			return false;
	}

	// The switch discriminant is evaluated in the enclosing scope before the case block exists.
	let variable = bindings.resolve(query.argument);
	if (variable === null && query.parent.type === 'SwitchStatement') {
		const { references } = bindings.sourceCode.getScope(query.parent.parent);
		const reference = references.find(item => item.identifier === query.argument);
		variable = reference?.resolved ?? null;
	}
	if (variable === null) return false;

	const definition = unwrittenDefinition(variable);
	if (definition === null) return false;

	if (services !== null) {
		const { checker } = services;
		const type = typeAtLocation(services, query.argument);
		if (type === null || !type.isUnion() || isNeverOrTopType(checker, type)) return false;

		const primitive = primitiveType(services, value);
		return (
			checker.isTypeAssignableTo(checker.getUndefinedType(), type) &&
			!checker.isTypeAssignableTo(checker.getNullType(), type) &&
			checker.isTypeAssignableTo(checker.getNonNullableType(type), primitive)
		);
	}

	const { name } = definition;
	const annotation = name.typeAnnotation?.typeAnnotation;
	if (typeof annotation === 'undefined') return false;

	const kind = primitiveKeyword(value);
	const { sourceCode } = bindings;
	const resolved = fullyExpanded(sourceCode, written(annotation));
	const { type } = resolved;
	if (type.type !== 'TSUnionType') {
		return type.type === kind && definition.type === 'Parameter' && isOptionalParameter(name);
	}

	const { types } = type;
	if (types.length !== 2) return false;

	const [a, b] = types;
	if (typeof a === 'undefined' || typeof b === 'undefined') return false;

	const { type: first } = fullyExpanded(sourceCode, within(resolved, a));
	const { type: second } = fullyExpanded(sourceCode, within(resolved, b));
	return (
		(first.type === kind && second.type === 'TSUndefinedKeyword') ||
		(first.type === 'TSUndefinedKeyword' && second.type === kind)
	);
}

type Primitive = 'string' | 'number' | 'boolean';

function primitiveType({ checker }: TypeServices, value: Primitive) {
	switch (value) {
		case 'string':
			return checker.getStringType();
		case 'number':
			return checker.getNumberType();
		case 'boolean':
			return checker.getBooleanType();
	}
}

function primitiveKeyword(value: Primitive) {
	switch (value) {
		case 'string':
			return 'TSStringKeyword';
		case 'number':
			return 'TSNumberKeyword';
		case 'boolean':
			return 'TSBooleanKeyword';
	}
}
