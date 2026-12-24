import type { ESTree, SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import {
	fullyExpanded,
	globalTypeName,
	type ResolvedType,
	someUnionMember,
	TypeVisits,
	within,
	written,
} from '#ast/type-aliases.ts';

interface Contract {
	result: ResolvedType;
	unknown: boolean;
	literal: boolean;
	synchronous: boolean;
	promise: boolean;
	/** The widening rule has already reported this annotation. */
	widened: boolean;
}

/** The three return diagnostics share the same written contract for every exit of a function. */
export class ReturnContracts {
	readonly #sourceCode: SourceCode;
	readonly #results = new WeakMap<ESTree.TSType, Contract>();

	constructor(sourceCode: SourceCode) {
		this.#sourceCode = sourceCode;
	}

	get(type: ESTree.TSType) {
		const cached = this.#results.get(type);
		if (typeof cached !== 'undefined') return cached;

		const result = fullyExpanded(this.#sourceCode, written(type));
		const contract: Contract = {
			result,
			unknown: false,
			literal: false,
			synchronous: false,
			promise: false,
			widened: false,
		};
		this.#results.set(type, contract);
		inspect(this.#sourceCode, contract);
		return contract;
	}
}

/** Inspect promise payloads for literals and `unknown` without counting them as synchronous branches. */
function inspect(sourceCode: SourceCode, contract: Contract) {
	const payloads = new TypeVisits(sourceCode);

	visit(contract.result, true);

	function visit(result: ResolvedType, outer: boolean) {
		someUnionMember(sourceCode, result, member => {
			const value = promisedType(sourceCode, member);
			if (value === null) {
				const { type } = member.type;
				if (outer && type !== 'TSNeverKeyword') contract.synchronous = true;

				// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only literals and `unknown` need special handling.
				switch (type) {
					case 'TSLiteralType':
						contract.literal = true;
						break;
					case 'TSUnknownKeyword':
						contract.unknown = true;
						break;
					default:
						break;
				}
			} else {
				contract.promise = true;
				if (payloads.hasSeen(value.type, value.substitutions)) return false;

				visit(value, false);
			}

			return contract.unknown;
		});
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
