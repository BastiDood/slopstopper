import type { ESTree, SourceCode } from '@oxlint/plugins';

import { isUnsafeValue } from '#ast/dictionary-types.ts';
import { hasNode } from '#ast/has-node.ts';
import {
	fullyExpanded,
	type ResolvedType,
	typeDeclaration,
	within,
	written,
} from '#ast/type-aliases.ts';

/** Whether two references instantiate the same interface while replacing a readable member's type with unknown. */
export function erasesGenericMember(
	sourceCode: SourceCode,
	source: ESTree.TSType,
	target: ESTree.TSType,
) {
	const from = fullyExpanded(sourceCode, written(source));
	const to = fullyExpanded(sourceCode, written(target));
	if (from.type.type !== 'TSTypeReference' || to.type.type !== 'TSTypeReference') return false;

	const declaration = interfaceOf(sourceCode, from.type);
	if (declaration === null || declaration !== interfaceOf(sourceCode, to.type)) return false;

	const sourceArguments = from.type.typeArguments?.params ?? [];
	const targetArguments = to.type.typeArguments?.params ?? [];
	if (sourceArguments.length !== targetArguments.length) return false;

	let erases = false;
	for (const [index, argument] of targetArguments.entries()) {
		const sourceArgument = sourceArguments[index];
		if (typeof sourceArgument === 'undefined') return false;

		const before = fullyExpanded(sourceCode, within(from, sourceArgument));
		const after = fullyExpanded(sourceCode, within(to, argument));
		if (sameArgument(sourceCode, before, after)) continue;
		if (
			after.type.type !== 'TSUnknownKeyword' ||
			before.type.type === 'TSNeverKeyword' ||
			isUnsafeValue(sourceCode, before) ||
			!hasReadableSlot(sourceCode, declaration, index)
		) {
			return false;
		}

		erases = true;
	}
	return erases;
}

function interfaceOf(sourceCode: SourceCode, { typeName }: ESTree.TSTypeReference) {
	if (typeName.type !== 'Identifier') return null;

	const declaration = typeDeclaration(sourceCode, typeName);
	return declaration?.type === 'TSInterfaceDeclaration' ? declaration : null;
}

/** A directly declared property of the type parameter makes its type observable on a read. */
function hasReadableSlot(
	sourceCode: SourceCode,
	{ typeParameters, body }: ESTree.TSInterfaceDeclaration,
	index: number,
) {
	const parameter = typeParameters?.params[index];
	return (
		typeof parameter !== 'undefined' &&
		body.body.some(member => {
			if (member.type !== 'TSPropertySignature') return false;

			const type = member.typeAnnotation?.typeAnnotation;
			return (
				type?.type === 'TSTypeReference' &&
				type.typeName.type === 'Identifier' &&
				typeDeclaration(sourceCode, type.typeName) === parameter
			);
		})
	);
}

/** Identical resolved syntax nodes, broad primitives, or two unparameterized references to the same binding. */
function sameArgument(sourceCode: SourceCode, before: ResolvedType, after: ResolvedType) {
	if (before.type === after.type) return true;

	const left = before.type;
	const right = after.type;
	if (left.type !== right.type) return false;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Other compound arguments are not proved equal.
	switch (left.type) {
		case 'TSStringKeyword':
		case 'TSNumberKeyword':
		case 'TSBooleanKeyword':
		case 'TSBigIntKeyword':
		case 'TSSymbolKeyword':
		case 'TSUnknownKeyword':
			return true;
		case 'TSTypeReference': {
			if (
				right.type !== 'TSTypeReference' ||
				hasNode(left.typeArguments) ||
				hasNode(right.typeArguments) ||
				left.typeName.type !== 'Identifier' ||
				right.typeName.type !== 'Identifier'
			) {
				return false;
			}

			const declaration = typeDeclaration(sourceCode, left.typeName);
			return (
				declaration !== null && declaration === typeDeclaration(sourceCode, right.typeName)
			);
		}
		default:
			return false;
	}
}
