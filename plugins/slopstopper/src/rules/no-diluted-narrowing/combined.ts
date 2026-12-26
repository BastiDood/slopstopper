import type { ESTree, SourceCode, Variable } from '@oxlint/plugins';

import { isExportedVariable, readsOf } from '#ast/bindings.ts';
import { isVisiblyBoolean } from '#ast/booleans.ts';
import { hasNode } from '#ast/has-node.ts';
import { outermostUse, outermostWrapper } from '#ast/members.ts';
import { isWithin } from '#ast/ranges.ts';

import { functionVariable, memberOf } from './bindings.ts';
import {
	argumentIndex,
	type Comparison,
	comparisonOf,
	type RuntimeFunction,
} from './conditions.ts';
import { isSamePath } from './paths.ts';
import type { Analysis, Predicate } from './predicates.ts';

/**
 * The value that a public function hides behind an unrelated condition. Nothing else in the function reads the parameter
 * that holds the value, so the check does not guard another operand. It only tells the caller whether it can use the
 * value.
 */
export function combinedProof(
	{ paths, services, isCaseComparand }: Analysis,
	{ fn, conditions, proofs }: Predicate,
) {
	const [proof, ...others] = proofs;
	const { sourceCode } = paths.bindings;
	return typeof proof !== 'undefined' &&
		conditions.length > proofs.length &&
		proof.test.kind === 'absence' &&
		// A test for the absence of another value asks how the two relate, as in a transition.
		conditions.every(({ node }) => {
			const other = comparisonOf(paths, isCaseComparand, node);
			return other?.test.kind !== 'absence' || isSamePath(other.path, proof.path);
		}) &&
		others.every(({ test }) => test.kind === 'absence') &&
		argumentIndex(fn, proof.path.root) !== null &&
		hasUnseenCallers(sourceCode, fn) &&
		(services !== null || returnsVisibleBoolean(sourceCode, fn)) &&
		!readsHolder(sourceCode, fn, proof.path.root, proofs)
		? proof
		: null;
}

/** Whether code that the rule cannot see calls the function under a contract that its author owns. */
function hasUnseenCallers(sourceCode: SourceCode, fn: RuntimeFunction) {
	const member = memberOf(fn);
	if (member !== null) {
		return (
			member.key.type !== 'PrivateIdentifier' &&
			member.accessibility !== 'private' &&
			('kind' in member || !hasNode(member.typeAnnotation)) &&
			!isDerived(member.parent.parent)
		);
	}

	const { parent } = fn;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only an export exposes a function to other files.
	switch (parent.type) {
		case 'ExportNamedDeclaration':
		case 'ExportDefaultDeclaration':
			return true;
		case 'VariableDeclarator':
			if (hasNode(parent.id.typeAnnotation)) return false;
			break;
		default:
			break;
	}

	const variable = functionVariable(sourceCode, fn);
	return variable !== null && isExportedVariable(variable);
}

/** Whether a base class or an interface can require the boolean. */
function isDerived(node: ESTree.Node | null) {
	if (node === null || !('superClass' in node)) return false;
	if (node.superClass !== null) return true;

	// Plain JavaScript parsers omit the list.
	const { implements: contracts } = node;
	return typeof contracts !== 'undefined' && contracts.length > 0;
}

/** Without types, an operand such as a call can make the function return another value. */
function returnsVisibleBoolean(sourceCode: SourceCode, { body, returnType }: RuntimeFunction) {
	if (returnType?.typeAnnotation.type === 'TSBooleanKeyword') return true;
	if (body === null) return false;
	if (body.type !== 'BlockStatement') return isVisiblyBoolean(sourceCode, body);

	const last = body.body.at(-1);
	return (
		last?.type === 'ReturnStatement' &&
		last.argument !== null &&
		isVisiblyBoolean(sourceCode, last.argument)
	);
}

/** Whether the function reads a parameter outside the proofs, also through a local binding. */
function readsHolder(
	sourceCode: SourceCode,
	fn: RuntimeFunction,
	holder: ESTree.Node,
	proofs: readonly Comparison[],
) {
	const visited = new Set<Variable>();
	return sourceCode
		.getDeclaredVariables(fn)
		.some(
			variable =>
				variable.identifiers.some(({ range }) => isWithin(range, holder.range)) &&
				isRead(variable),
		);

	function isRead(variable: Variable): boolean {
		if (visited.has(variable)) return false;
		visited.add(variable);
		return readsOf(variable).some(({ identifier }) => {
			if (proofs.some(({ node }) => isWithin(identifier.range, node.range))) return false;

			let read = outermostUse(identifier);
			while (read.parent?.type === 'MemberExpression' && read.parent.object === read) {
				read = outermostWrapper(read.parent);
			}

			// The reads of a local binding count instead of its initializer.
			const { parent } = read;
			return (
				parent?.type !== 'VariableDeclarator' ||
				sourceCode.getDeclaredVariables(parent).some(local => isRead(local))
			);
		});
	}
}
