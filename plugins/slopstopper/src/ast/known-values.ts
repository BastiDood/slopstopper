import type { ESTree, SourceCode, Variable } from '@oxlint/plugins';

import { bindingAnnotation, unvisitedVariable, unwrittenDefinition } from '#ast/bindings.ts';
import { isUnsafeValue } from '#ast/dictionary-types.ts';
import { fullyExpanded, written } from '#ast/type-aliases.ts';
import { isNeverOrTopType, typeAtLocation, type TypeServices } from '#type-services.ts';

/** Whether a value has type information that an explicit unknown annotation would erase. */
export function isKnownBeforeErasure(
	sourceCode: SourceCode,
	services: TypeServices | null,
	value: ESTree.Expression,
) {
	if (services !== null) {
		const type = typeAtLocation(services, value);
		return type !== null && !isNeverOrTopType(services.checker, type);
	}

	const origin = valueOrigin(sourceCode, value);
	if (origin === null) return false;
	if (origin === 'known') return true;

	const type = written(origin);
	const { type: resolved } = fullyExpanded(sourceCode, type);
	return resolved.type !== 'TSNeverKeyword' && !isUnsafeValue(sourceCode, type);
}

/** The written type of a value, carried through stable aliases without losing an intervening annotation. */
export function writtenValueType(sourceCode: SourceCode, value: ESTree.Expression) {
	const origin = valueOrigin(sourceCode, value);
	return origin === 'known' ? null : origin;
}

function valueOrigin(
	sourceCode: SourceCode,
	value: ESTree.Expression,
	visited: Variable[] = [],
): ESTree.TSType | 'known' | null {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- These values may lead to a written source type.
	switch (value.type) {
		case 'TSAsExpression':
		case 'TSTypeAssertion':
			return value.typeAnnotation;
		case 'TSNonNullExpression':
		case 'TSSatisfiesExpression':
			return valueOrigin(sourceCode, value.expression, visited);
		case 'Identifier': {
			const variable = unvisitedVariable(sourceCode, visited, value);
			const definition = variable === null ? null : unwrittenDefinition(variable);
			if (definition === null) return null;

			const annotation = bindingAnnotation(definition);
			if (annotation !== null) return annotation.typeAnnotation;

			const init =
				definition.node.type === 'VariableDeclarator' &&
				definition.node.id.type === 'Identifier'
					? definition.node.init
					: null;
			return init === null ? null : valueOrigin(sourceCode, init, visited);
		}
		default:
			return isKnownValue(value) ? 'known' : null;
	}
}

/** Whether an expression spells out its own type without looking up an identifier or a call. */
export function isKnownValue(node: ESTree.Expression) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only literals and constructions spell out their type.
	switch (node.type) {
		case 'ObjectExpression':
		case 'ArrayExpression':
		case 'ArrowFunctionExpression':
		case 'FunctionExpression':
		case 'ClassExpression':
		case 'NewExpression':
		case 'Literal':
		case 'TemplateLiteral':
		case 'UnaryExpression':
			return true;
		default:
			return false;
	}
}
