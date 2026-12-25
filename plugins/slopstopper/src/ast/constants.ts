import type { ESTree, Reference, Scope, SourceCode } from '@oxlint/plugins';

import { findVariable, isBound, isGlobal } from '#ast/bindings.ts';
import { unwrap } from '#ast/discriminant.ts';
import { methodName } from '#ast/known-arrays.ts';

const CONSTANT_CASE_REGEX = /^_*[A-Z][\dA-Z]*(?:_[\dA-Z]+)*$/u;

/** Matches a boundary between two words in a camelCase or PascalCase name, such as `x|A` in `maxAttempts`. */
const WORD_BOUNDARY_REGEX = /(?<=[\da-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/gu;

export function isConstantCase(name: string) {
	return CONSTANT_CASE_REGEX.test(name);
}

/** Spells a name in `SCREAMING_CASE`. The result can still be invalid, as for a name that contains `$`. */
export function toConstantCase(name: string) {
	return name.replaceAll(WORD_BOUNDARY_REGEX, '_').toUpperCase();
}

/** The scope that holds the top-level bindings of a file. */
export function topLevelScope({ scopeManager: { scopes } }: SourceCode) {
	// A file without imports or exports can parse as a script, which declares its constants globally.
	return scopes.find(({ type }) => type === 'module') ?? scopes.at(0) ?? null;
}

/** Whether the source alone spells a scalar: a scalar or regex literal, arithmetic on them, or a symbol. */
export function isScalarConstant(sourceCode: SourceCode, expression: ESTree.Expression): boolean {
	const node = unwrap(expression);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Other expressions read bindings or create objects, so `default` covers the rest.
	switch (node.type) {
		case 'Literal':
			return true;
		case 'TemplateLiteral':
			return node.expressions.length === 0;
		case 'UnaryExpression':
			return isScalarConstant(sourceCode, node.argument);
		case 'BinaryExpression':
			return (
				node.left.type !== 'PrivateIdentifier' &&
				isScalarConstant(sourceCode, node.left) &&
				isScalarConstant(sourceCode, node.right)
			);
		case 'CallExpression':
			return isSymbolCall(sourceCode, node);
		default:
			return false;
	}
}

/** Whether a call is `Symbol(...)` or `Symbol.for(...)`. */
function isSymbolCall(sourceCode: SourceCode, { callee }: ESTree.CallExpression) {
	const node = unwrap(callee);
	return node.type === 'MemberExpression'
		? methodName(node) === 'for' && isGlobal(sourceCode, node.object, 'Symbol')
		: isGlobal(sourceCode, node, 'Symbol');
}

/**
 * Whether references can use a new top-level name without another binding capturing it. A direct `eval` can read any
 * name, so nothing is free beside one.
 */
export function isFreeName(scope: Scope, references: readonly Reference[], name: string) {
	if (isBound(scope, name) || readsEval(scope)) return false;
	for (const { from } of references) {
		for (let current = from; current !== scope;) {
			if (current.set.has(name) || current.upper === null) return false;
			current = current.upper;
		}
	}
	return true;
}

/** Whether a file mentions the global `eval`, which some parsers resolve and others leave unresolved. */
function readsEval(scope: Scope) {
	const variable = findVariable(scope, 'eval');
	return variable === null
		? scope.through.some(({ identifier }) => identifier.name === 'eval')
		: variable.references.length > 0;
}
