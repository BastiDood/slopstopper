import type { ESTree, Fixer, SourceCode } from '@oxlint/plugins';

import {
	isNeverOrTopType,
	type Type,
	type TypeChecker,
	typeAtLocation,
	typeServicesOf,
	type TypeServices,
} from '#type-services.ts';

/**
 * Whether a negation may flip the operator of a relational comparison (`<`, `<=`, `>`, or `>=`), as in `a > b` to
 * `a <= b`. The flip changes the result when an operand is `NaN`, or converts to it.
 */
export type RelationalFlip = (comparison: BinaryNode) => boolean;

/**
 * A node of type `BinaryExpression`: a binary expression, or `#x in o`, whose left operand is a private name. A
 * `RelationalFlip` receives only those with a relational operator.
 */
export type BinaryNode = ESTree.BinaryExpression | ESTree.PrivateInExpression;

/**
 * Builds the `RelationalFlip` predicate for a file that flips only what the type checker proves free of `NaN`: a
 * comparison of two `string` operands, or of two `bigint` operands. Neither converts to a number. Without type
 * information, it flips nothing. The checker sees each comparison once, however many rewrites ask. Call it once per
 * file.
 */
export function relationalFlipsOf(sourceCode: SourceCode) {
	const services = typeServicesOf(sourceCode);
	const proofs = new WeakMap<BinaryNode, boolean>();
	return (comparison: BinaryNode) => {
		if (services === null) return false;

		let proof = proofs.get(comparison);
		if (typeof proof === 'undefined') {
			proof = comparesWithoutNaN(services, comparison.left, comparison.right);
			proofs.set(comparison, proof);
		}
		return proof;
	};
}

/** Whether both operands are of type `string`, or both are of type `bigint`. */
function comparesWithoutNaN(services: TypeServices, left: ESTree.Node, right: ESTree.Node) {
	const { checker } = services;
	const leftType = typeAtLocation(services, left);
	const rightType = typeAtLocation(services, right);
	return (
		leftType !== null &&
		rightType !== null &&
		[checker.getStringType(), checker.getBigIntType()].some(
			target => fitsOnly(checker, leftType, target) && fitsOnly(checker, rightType, target),
		)
	);
}

/**
 * Whether every value of a type belongs to `target`. A top type or `never` does not count, and neither does a type that
 * takes `undefined` or `null`, which every type takes without `strictNullChecks`.
 */
function fitsOnly(checker: TypeChecker, type: Type, target: Type) {
	return (
		checker.isTypeAssignableTo(type, target) &&
		!isNeverOrTopType(checker, type) &&
		!checker.isTypeAssignableTo(checker.getUndefinedType(), type) &&
		!checker.isTypeAssignableTo(checker.getNullType(), type)
	);
}

/**
 * The suggestions of a report whose fix writes `fixed`, which flips only what `relationalFlipsOf` proves, or `null`
 * without a fix. The `flipRelational` suggestion writes `flipped`, which flips every relational comparison, unless the
 * fix already reads the same.
 */
export function flipSuggestions(node: ESTree.Node, fixed: string | null, flipped: string) {
	return flipped === fixed
		? []
		: [
				{
					messageId: 'flipRelational',
					fix: (fixer: Fixer) => fixer.replaceText(node, flipped),
				},
			];
}
