import type { ESTree } from '@oxlint/plugins';

import { isVisiblyNonBoolean } from '#ast/booleans.ts';
import type { CaseComparand } from '#ast/discriminant.ts';
import { hasNode } from '#ast/has-node.ts';
import { returnTypeOf, typeAtLocation, type TypeServices } from '#type-services.ts';

import { memberOf } from './bindings.ts';
import {
	argumentIndex,
	type Comparison,
	type Condition,
	proofOf,
	returnConditions,
	type RuntimeFunction,
} from './conditions.ts';
import { isSamePath, type PathIndex } from './paths.ts';

/** What the rule needs to resolve and compare expressions of one file. */
export interface Analysis {
	readonly paths: PathIndex;
	readonly isCaseComparand: CaseComparand;
	readonly services: TypeServices | null;
	/** The condition keys of each logical chain that several predicates compare. */
	readonly chainKeys: Map<ESTree.LogicalExpression, ReadonlySet<string | null>>;
}

/** A function that proves something about a value on one of its two outcomes. */
export interface Predicate {
	readonly fn: RuntimeFunction;
	readonly outcome: boolean;
	readonly conditions: readonly Condition[];
	readonly proofs: readonly Comparison[];
}

/** The proof that a function drops when it returns only a boolean. The type checker answers last because it is slow. */
export function predicateOf(analysis: Analysis, fn: RuntimeFunction): Predicate | null {
	if (fn.generator || !allowsBoolean(fn) || !isNamed(fn)) return null;
	for (const outcome of [true, false]) {
		const predicate = predicateFor(analysis, fn, outcome);
		if (predicate !== null) {
			return resolvesToBoolean(analysis.services, fn) ? predicate : null;
		}
	}
	return null;
}

/** An inline callback answers to its caller. No other code can name it. */
function isNamed(fn: RuntimeFunction) {
	if (memberOf(fn) !== null) return true;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these parents give a function a name or an importer.
	switch (fn.parent.type) {
		case 'VariableDeclarator':
		case 'ExportDefaultDeclaration':
			return true;
		default:
			return fn.type === 'FunctionDeclaration';
	}
}

function predicateFor(
	{ paths, isCaseComparand, services }: Analysis,
	fn: RuntimeFunction,
	outcome: boolean,
): Predicate | null {
	const conditions = returnConditions(paths, fn, outcome);
	if (conditions === null) return null;

	const { sourceCode } = paths.bindings;
	const proofs: Comparison[] = [];
	for (const condition of conditions) {
		if (isVisiblyNonBoolean(sourceCode, condition.node)) return null;

		const proof = proofOf(paths, isCaseComparand, condition);
		if (proof !== null) proofs.push(proof);
	}

	if (proofs.length === 0 || infersPredicate(fn, conditions, proofs)) return null;

	const narrowing = proofs.filter(proof => canNarrow(services, proof));
	return narrowing.length === 0 ? null : { fn, outcome, conditions, proofs: narrowing };
}

/** Whether TypeScript infers a type predicate, so that a caller of the function still narrows its argument. */
function infersPredicate(
	fn: RuntimeFunction,
	conditions: readonly Condition[],
	proofs: readonly Comparison[],
) {
	const { async, body, returnType } = fn;
	const [first, ...others] = proofs;
	if (
		async ||
		typeof first === 'undefined' ||
		proofs.length !== conditions.length ||
		hasNode(returnType) ||
		(body?.type === 'BlockStatement' && body.body.some(({ type }) => type === 'IfStatement'))
	) {
		return false;
	}

	const { root, keys } = first.path;
	if (root.type !== 'Identifier' || argumentIndex(fn, root) === null) return false;

	// A case comparison on a property narrows the object that holds it.
	return keys.length === 0
		? others.every(({ path }) => isSamePath(path, first.path))
		: keys.length === 1 && others.length === 0 && first.test.kind === 'case';
}

/** Whether the written return type allows a boolean. */
function allowsBoolean({ async, returnType }: RuntimeFunction) {
	if (returnType === null || typeof returnType === 'undefined') return true;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these types can describe a boolean result.
	switch (returnType.typeAnnotation.type) {
		case 'TSBooleanKeyword':
			return true;
		case 'TSTypeReference':
			return async;
		default:
			return false;
	}
}

function resolvesToBoolean(services: TypeServices | null, fn: RuntimeFunction) {
	if (services === null) return true;

	const type = returnTypeOf(services, fn);
	if (type === null) return true;

	const { checker } = services;
	return checker.isTypeAssignableTo(
		checker.getAwaitedType(type) ?? type,
		checker.getBooleanType(),
	);
}

/** Whether the type of the checked value has a member that the comparison removes. Assumes so without types. */
function canNarrow(services: TypeServices | null, { subject, test }: Comparison) {
	if (services === null) return true;

	const type = typeAtLocation(services, subject);
	if (type === null) return true;
	return test.kind === 'absence'
		? services.checker.getNonNullableType(type) !== type
		: type.isUnion();
}
