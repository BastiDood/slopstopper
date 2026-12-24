import type { SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { fullyExpanded, globalTypeName, type ResolvedType, within } from '#ast/type-aliases.ts';

/** Whether the written return type hands its caller unknown, directly or through a promise. */
export function returnsUnknown(sourceCode: SourceCode, result: ResolvedType): boolean {
	const resolved = fullyExpanded(sourceCode, result);
	const { type } = resolved;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Other nodes can hold unknown only through a promise reference.
	switch (type.type) {
		case 'TSUnknownKeyword':
			return true;
		case 'TSUnionType':
			return type.types.some(member => returnsUnknown(sourceCode, within(resolved, member)));
		default: {
			const value = promisedType(sourceCode, resolved);
			return value !== null && returnsUnknown(sourceCode, value);
		}
	}
}

/** The value type of a global Promise or PromiseLike reference in its alias context. */
export function promisedType(sourceCode: SourceCode, resolved: ResolvedType) {
	const { type } = resolved;
	if (type.type !== 'TSTypeReference') return null;

	const name = globalTypeName(sourceCode, type);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only the library's promise names count here.
	switch (name) {
		case 'Promise':
		case 'PromiseLike': {
			const argument = onlyElement(type.typeArguments?.params ?? []);
			return argument === null ? null : within(resolved, argument);
		}
		default:
			return null;
	}
}
