import type { ESTree, Range } from '@oxlint/plugins';

import { isNeverReassigned, readsOf } from '#ast/bindings.ts';
import { staticKey, unwrap } from '#ast/discriminant.ts';
import { callOf, outermostUse, outermostWrapper } from '#ast/members.ts';
import { nodesWithin } from '#ast/ranges.ts';
import { typeAtLocation, type TypeServices } from '#type-services.ts';

import { functionVariable, memberOf } from './bindings.ts';
import {
	argumentIndex,
	type Comparison,
	comparisonOf,
	type RuntimeFunction,
	type Test,
} from './conditions.ts';
import { isPrefix, isSamePath, type Path, type PathIndex } from './paths.ts';
import type { Analysis, Predicate } from './predicates.ts';
import { provenRegions } from './regions.ts';
import type { Trace } from './trace.ts';

/** The first caller that narrows a proven value again. */
export function recheckOf(analysis: Analysis, trace: Trace, { fn, outcome, proofs }: Predicate) {
	const { paths } = analysis;
	for (const use of usesOf(analysis, trace, fn)) {
		const regions = provenRegions(paths.bindings, { node: use, holds: outcome });
		if (regions.length === 0) continue;
		for (const proof of proofs) {
			const path = pathAt(analysis, fn, use, proof.path);
			if (path === null) continue;

			for (const region of regions) {
				const node = checkWithin(region, use, { proof, path });
				if (node !== null) return { proof, node };
			}
		}
	}
	return null;

	function checkWithin(region: Range, use: ESTree.Expression, { proof, path }: Expected) {
		for (const node of nodesWithin(trace.checks, region)) {
			const check = checkOf(analysis, node);
			if (
				check !== null &&
				isSamePath(check.path, path) &&
				isRepeated(analysis.services, check.test, proof, proofs) &&
				!isStale(analysis, trace, { use, check: node, subject: check.subject, proof, path })
			) {
				return node;
			}
		}
		return null;
	}
}

interface Expected {
	readonly proof: Comparison;
	/** The proven value from the view of the caller. */
	readonly path: Path;
}

/** A check after a call, with the expression whose value it checks. */
interface Recheck extends Expected {
	readonly use: ESTree.Expression;
	readonly check: ESTree.Expression;
	readonly subject: ESTree.Expression;
}

/** The expressions whose value is the result of the function. */
function* usesOf({ paths }: Analysis, { members }: Trace, fn: RuntimeFunction) {
	const member = memberOf(fn);
	if (member === null) {
		const variable = functionVariable(paths.bindings.sourceCode, fn);
		if (variable === null || !isNeverReassigned(variable)) return;
		for (const { identifier } of readsOf(variable)) {
			const call = callOf(outermostUse(identifier));
			if (call !== null) yield call;
		}
		return;
	}

	const key = staticKey(member.key, member.computed);
	if (key === null || member.static) return;

	const accesses = members.get(key);
	if (typeof accesses === 'undefined') return;

	const isGetter = member.type === 'MethodDefinition' && member.kind === 'get';
	for (const node of nodesWithin(accesses, member.parent.range)) {
		const receiver = paths.of(node.object);
		if (receiver?.root !== member.parent) continue;

		const use = isGetter ? node : callOf(outermostWrapper(node));
		if (use !== null) yield use;
	}
}

/** The path of a proven value at a call: a parameter becomes its argument. */
function pathAt({ paths }: Analysis, fn: RuntimeFunction, use: ESTree.Expression, path: Path) {
	const index = argumentIndex(fn, path.root);
	if (index === null) return path;
	if (use.type !== 'CallExpression') return null;

	for (const [position, argument] of use.arguments.entries()) {
		if (argument.type === 'SpreadElement') return null;
		if (position < index) continue;

		const base = paths.of(argument);
		return base === null ? null : { root: base.root, keys: [...base.keys, ...path.keys] };
	}
	return null;
}

/** What an expression checks. The operators for nullable values rule out both `null` and `undefined`. */
function checkOf({ paths, isCaseComparand }: Analysis, node: ESTree.Expression) {
	if (node.type === 'BinaryExpression') return comparisonOf(paths, isCaseComparand, node);

	const receiver = nullableReceiver(node);
	const path = receiver === null ? null : paths.of(receiver);
	if (receiver === null || path === null) return null;

	const test: Test = { kind: 'absence', sentinel: 'both' };
	return { subject: receiver, path, test };
}

function nullableReceiver(node: ESTree.Expression) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these expressions expect a nullable value.
	switch (node.type) {
		case 'TSNonNullExpression':
			return node.expression;
		case 'LogicalExpression':
			return node.left;
		case 'MemberExpression':
			return node.object.type === 'Super' ? null : node.object;
		case 'CallExpression':
			return node.callee.type === 'Super' ? null : node.callee;
		default:
			return null;
	}
}

/** Whether a check tests nothing that the function has not proven. */
function isRepeated(
	services: TypeServices | null,
	check: Test,
	proof: Comparison,
	proofs: readonly Comparison[],
) {
	const { test } = proof;
	return test.kind === 'case'
		? check.kind === 'case' && check.key === test.key
		: check.kind === 'absence' &&
				(test.sentinel === 'both' ||
					check.sentinel === test.sentinel ||
					(check.sentinel === 'both' &&
						provesPresence(services, proof, test.sentinel, proofs)));
}

/** Whether a check for one sentinel leaves no other. Without types, it counts as enough. */
function provesPresence(
	services: TypeServices | null,
	{ subject, path }: Comparison,
	sentinel: 'null' | 'undefined',
	proofs: readonly Comparison[],
) {
	if (services === null) return true;
	if (
		proofs.some(
			({ test, path: other }) =>
				test.kind === 'absence' && test.sentinel !== sentinel && isSamePath(other, path),
		)
	) {
		return true;
	}

	const type = typeAtLocation(services, subject);
	if (type === null) return true;

	const { checker } = services;
	const other = sentinel === 'null' ? checker.getUndefinedType() : checker.getNullType();
	return !checker.isTypeAssignableTo(other, type);
}

/**
 * Whether the value can change around the call and the check, so that the check is necessary. Only properties can
 * change, because every root is a binding without writes. Another pass of a loop and a callback run at another time.
 */
function isStale(
	{ paths }: Analysis,
	{ effects }: Trace,
	{ use, check, subject, proof, path }: Recheck,
) {
	if (path.keys.length === 0) return false;
	if (repeatingScope(use) !== repeatingScope(check)) return true;

	// An alias holds an older value. Effects count from its declaration.
	let [, start] = use.range;
	const sources = use.type === 'CallExpression' ? [subject, ...use.arguments] : [subject];
	for (const source of sources) {
		const declared = source.type === 'SpreadElement' ? null : aliasEnd(paths, source, path);
		if (declared !== null) start = Math.min(start, declared);
	}

	for (const effect of nodesWithin(effects, [start, check.range[0]])) {
		if (effect !== use && changes(paths, effect, { proof, path })) return true;
	}
	return false;
}

/** Whether running an expression can change a proven property. */
function changes(paths: PathIndex, effect: ESTree.Node, { proof, path }: Expected) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- The trace holds only these effects.
	switch (effect.type) {
		case 'AwaitExpression':
		case 'YieldExpression':
		case 'ForOfStatement':
			return true;
		case 'AssignmentExpression':
			return writes(paths, effect.left, path);
		case 'UpdateExpression':
			return writes(paths, effect.argument, path);
		case 'CallExpression': {
			// TypeScript keeps the narrowing across a call. A parser relies on calls that move it to another case.
			const { callee, arguments: args } = effect;
			if (proof.test.kind === 'absence' || callee.type === 'Super') return false;

			const target = paths.of(callee);
			return (
				target?.root === path.root || args.some(argument => passes(paths, argument, path))
			);
		}
		default:
			return false;
	}
}

/** Whether an argument is the object that holds the property. */
function passes(paths: PathIndex, argument: ESTree.Argument, path: Path) {
	const passed = argument.type === 'SpreadElement' ? null : paths.of(argument);
	return passed !== null && isPrefix(passed, path);
}

/** Whether an assignment replaces the property or an object that holds it. */
function writes(paths: PathIndex, target: ESTree.Node, path: Path) {
	const written = target.type === 'MemberExpression' ? paths.of(target) : null;
	return written !== null && isPrefix(written, path);
}

/** The end of the declaration that copies the value, or an object that holds it, into a variable of its own. */
function aliasEnd(paths: PathIndex, expression: ESTree.Expression, path: Path) {
	let node = unwrap(expression);
	while (node.type === 'MemberExpression' && node.object.type !== 'Super') {
		node = unwrap(node.object);
	}

	const definition = node.type === 'Identifier' ? paths.bindings.onlyDefinition(node) : null;
	if (definition?.type !== 'Variable') return null;

	const alias = paths.of(node);
	return alias === null || alias.root === definition.node || !isPrefix(alias, path)
		? null
		: definition.node.range[1];
}

/** The nearest loop or function around a node. Each run of it can see another value of a property. */
function repeatingScope(node: ESTree.Node) {
	for (let { parent } = node; parent !== null; { parent } = parent) {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only loops and functions run their code again.
		switch (parent.type) {
			case 'ForStatement':
			case 'ForInStatement':
			case 'ForOfStatement':
			case 'WhileStatement':
			case 'DoWhileStatement':
			case 'FunctionDeclaration':
			case 'FunctionExpression':
			case 'ArrowFunctionExpression':
				return parent;
			default:
				break;
		}
	}
	return null;
}
