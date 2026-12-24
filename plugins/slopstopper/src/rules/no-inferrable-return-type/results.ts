import type { ESTree, SourceCode } from '@oxlint/plugins';

import { bindingAnnotation, onlyDefinition } from '#ast/bindings.ts';
import { unwrap } from '#ast/discriminant.ts';
import { promisedType } from '#ast/return-types.ts';
import { fullyExpanded, type ResolvedType, within, written } from '#ast/type-aliases.ts';

/** A mixed promise contract preserves its synchronous result when the caller can use it immediately. */
export function isMixedPromiseResult(sourceCode: SourceCode, result: ResolvedType) {
	const resolved = fullyExpanded(sourceCode, result);
	const members = resultMembers(sourceCode, resolved);
	return (
		members.some(member => promisedType(sourceCode, member) !== null) &&
		members.some(
			member =>
				promisedType(sourceCode, member) === null && member.type.type !== 'TSNeverKeyword',
		)
	);
}

/** A literal result explicitly constrains which values the function can return. */
export function hasLiteralContract(sourceCode: SourceCode, result: ResolvedType): boolean {
	return resultMembers(sourceCode, fullyExpanded(sourceCode, result)).some(member => {
		if (member.type.type === 'TSLiteralType') return true;

		const value = promisedType(sourceCode, member);
		return value !== null && hasLiteralContract(sourceCode, value);
	});
}

function resultMembers(sourceCode: SourceCode, resolved: ResolvedType): ResolvedType[] {
	const { type } = resolved;
	return type.type === 'TSUnionType'
		? type.types.flatMap(member =>
				resultMembers(sourceCode, fullyExpanded(sourceCode, within(resolved, member))),
			)
		: [resolved];
}

/** Whether a return expression can use its annotation to type an object, collection, or callback. */
export function usesContextualResult(value: ESTree.Expression): boolean {
	const node = unwrap(value);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only literals or expressions that select them need the exemption.
	switch (node.type) {
		case 'ObjectExpression':
		case 'ArrayExpression':
		case 'FunctionExpression':
		case 'ArrowFunctionExpression':
			return true;
		case 'ConditionalExpression':
			return usesContextualResult(node.consequent) || usesContextualResult(node.alternate);
		case 'LogicalExpression':
			return usesContextualResult(node.left) || usesContextualResult(node.right);
		default:
			return false;
	}
}

/** Some functions return the same primitive on every branch, independent of the surrounding annotation. */
export function hasUniformPrimitiveResult(
	sourceCode: SourceCode,
	{ body, async }: ESTree.Function | ESTree.ArrowFunctionExpression,
	result: ResolvedType,
	returns: readonly (ESTree.Expression | null)[],
) {
	if (body?.type !== 'BlockStatement' || !endsAbruptly(body.body.at(-1))) return false;

	const resolved = fullyExpanded(sourceCode, result);
	const expected = async ? promisedType(sourceCode, resolved) : resolved;
	if (expected === null) return false;

	const primitive = primitiveOfType(sourceCode, expected);
	return (
		primitive !== null &&
		returns.every(value => value !== null && primitiveOfValue(sourceCode, value) === primitive)
	);
}

/** A final return or throw rules out falling through, as do branches that both exit. */
function endsAbruptly(statement: ESTree.Node | null | undefined): boolean {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Untracked control flow may fall through.
	switch (statement?.type) {
		case 'BlockStatement':
			return endsAbruptly(statement.body.at(-1));
		case 'IfStatement':
			return endsAbruptly(statement.consequent) && endsAbruptly(statement.alternate);
		case 'ReturnStatement':
		case 'ThrowStatement':
			return true;
		default:
			return false;
	}
}

/** A literal or binding with an independently written broad primitive type. */
function primitiveOfValue(sourceCode: SourceCode, value: ESTree.Expression) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Untracked expressions do not prove a primitive.
	switch (value.type) {
		case 'Literal':
			return typeof value.value;
		case 'TemplateLiteral':
			return 'string';
		case 'Identifier': {
			const definition = onlyDefinition(sourceCode, value);
			if (definition === null) return null;

			const annotation = bindingAnnotation(definition);
			return annotation === null
				? null
				: primitiveOfType(sourceCode, written(annotation.typeAnnotation));
		}
		default:
			return null;
	}
}

function primitiveOfType(sourceCode: SourceCode, resolved: ResolvedType) {
	const { type } = fullyExpanded(sourceCode, resolved);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only broad primitives can be inferred across value returns.
	switch (type.type) {
		case 'TSBooleanKeyword':
			return 'boolean';
		case 'TSNumberKeyword':
			return 'number';
		case 'TSStringKeyword':
			return 'string';
		case 'TSBigIntKeyword':
			return 'bigint';
		default:
			return null;
	}
}
