import type { ESTree, Reference, SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import {
	constReads,
	isExportedVariable,
	isGlobal,
	isUnwritten,
	isUnwrittenLocal,
	readsOf,
} from '#ast/bindings.ts';
import { isCaseLiteral } from '#ast/case-comparand.ts';
import { type TableKind, type UnaryMethod, tableMember } from '#ast/case-list.ts';
import { unwrap } from '#ast/discriminant.ts';
import { functionOf } from '#ast/functions.ts';
import { methodTarget } from '#ast/known-arrays.ts';
import { absenceKind, isNullLiteral, negatedNumber } from '#ast/literals.ts';
import { isCallee, isTypeQueryName, outermostUse, outermostWrapper } from '#ast/members.ts';
import { isEquality } from '#ast/operators.ts';
import { propertyName } from '#ast/property-keys.ts';

/** An `A.includes(k)` call, whose member the `Set` rewrite renames to `.has`. */
interface IncludesUse {
	kind: 'includes';
	member: ESTree.MemberExpression;
}

/** A call preserves a receiver when it invokes the found member directly. */
interface CallUse {
	kind: 'call';
	receiver: boolean;
}

interface OtherUse {
	kind: 'membership' | 'value' | 'guard' | 'size' | 'type';
}

interface ValueUse {
	kind: 'value' | 'guard';
}

type ResultUse = ValueUse | CallUse;

interface ArraySelection {
	selection?: 'entry' | 'index';
}

interface PredicateSelection {
	selection: 'predicate';
	field: string | null;
	exposesRow: boolean;
}

/** How a read uses a table and, for an array, how it selects an entry. */
export type TableUse = (IncludesUse | OtherUse | CallUse) & (ArraySelection | PredicateSelection);

export interface TableRead {
	node: Reference['identifier'];
	use: TableUse;
}

interface LookupUseCollection {
	readonly reads: TableRead[];
	readonly aliases: ESTree.VariableDeclarator[];
}

/** Follow stable local aliases. The optional collection is complete only when every use qualifies. */
export function onlyLookupUses(
	sourceCode: SourceCode,
	kind: TableKind,
	reads: readonly Reference[],
	collect?: LookupUseCollection,
): boolean {
	for (const { identifier } of reads) {
		const use = tableUse(sourceCode, kind, identifier);
		if (use !== null) {
			collect?.reads.push({ node: identifier, use });
			continue;
		}

		const wrapper = outermostUse(identifier);
		const { parent } = wrapper;
		if (parent?.type !== 'VariableDeclarator' || parent.init !== wrapper) return false;

		const alias = aliasReads(sourceCode, parent);
		if (alias === null || alias.exported) return false;

		collect?.aliases.push(parent);
		if (!onlyLookupUses(sourceCode, kind, alias.reads, collect)) return false;
	}
	return true;
}

/**
 * How a read of a table of the given kind uses it, or `null` for any use that a `switch` cannot replace, such as a
 * write, a static member read, an argument, or iteration. The check reads only the syntax around the read, and it
 * allocates nothing for a read that it rejects, so a caller runs it before it builds a table's shape.
 */
export function tableUse(
	sourceCode: SourceCode,
	kind: TableKind,
	node: ESTree.Node,
): TableUse | null {
	const wrapper = outermostUse(node);
	if (isTypeQueryName(wrapper)) return { kind: 'type' };

	switch (kind) {
		case 'array':
			return arrayUse(sourceCode, wrapper);
		case 'set':
			return setUse(wrapper);
		case 'map':
			return mapUse(sourceCode, wrapper);
		case 'object':
			return objectUse(sourceCode, wrapper);
	}
}

/** Depending on its use, an array is a dense indexed tuple or a sequential search. */
function arrayUse(sourceCode: SourceCode, wrapper: ESTree.Node): TableUse | null {
	const { parent } = wrapper;
	if (parent?.type === 'MemberExpression' && parent.object === wrapper && isDynamicKey(parent)) {
		if (isWritten(parent)) return null;

		const use = resultUse(sourceCode, parent);
		return use === null ? null : { ...use, selection: 'index' };
	}

	const member = staticMember(wrapper);
	if (member === null) return null;

	const { name, call } = member;
	if (call === null) return name === 'length' ? { kind: 'size' } : null;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only indexed and search methods select a case.
	switch (name) {
		case 'includes':
			return { kind: 'includes', member: member.node };
		case 'indexOf':
			return { kind: positionUse(call.node), selection: 'entry' };
		case 'some':
		case 'every':
		case 'find':
		case 'findIndex':
			return predicateUse(sourceCode, name, call);
		default:
			return null;
	}
}

/** A search callback that compares its element or an own field with a stable outer identifier. */
function predicateUse(
	sourceCode: SourceCode,
	method: 'some' | 'every' | 'find' | 'findIndex',
	{ node: call, argument }: UnaryMethod,
): TableUse | null {
	const callback = functionOf(argument);
	if (callback === null || callback.async || callback.generator || callback.body === null) {
		return null;
	}

	const parameter = onlyElement(callback.params);
	const expected = method === 'every' ? '!==' : '===';
	const comparison = predicateExpression(callback.body);
	if (
		parameter?.type !== 'Identifier' ||
		comparison?.type !== 'BinaryExpression' ||
		comparison.operator !== expected
	) {
		return null;
	}

	const left = unwrap(comparison.left);
	const right = unwrap(comparison.right);
	const field =
		predicateField(sourceCode, parameter, left, right) ??
		predicateField(sourceCode, parameter, right, left);
	if (field === null) return null;

	const selector = { selection: 'predicate', field: field.name, exposesRow: false } as const;

	switch (method) {
		case 'find': {
			const result = resultUse(sourceCode, call);
			if (result === null || result.kind === 'call') return null;

			const wrapper = outermostWrapper(call);
			const { parent } = wrapper;
			return {
				...selector,
				kind: 'value',
				exposesRow: parent.type !== 'MemberExpression' || parent.object !== wrapper,
			};
		}
		case 'findIndex':
			return { ...selector, kind: positionUse(call) };
		case 'some':
		case 'every':
			return { ...selector, kind: 'membership' };
	}
}

/** A simple expression body or a block that only returns the comparison. */
function predicateExpression(body: ESTree.Expression | ESTree.BlockStatement) {
	if (body.type !== 'BlockStatement') return unwrap(body);

	const statement = onlyElement(body.body);
	return statement?.type === 'ReturnStatement' && statement.argument !== null
		? unwrap(statement.argument)
		: null;
}

function predicateField(
	sourceCode: SourceCode,
	parameter: ESTree.BindingIdentifier,
	element: ESTree.Expression,
	target: ESTree.Expression,
) {
	if (
		target.type !== 'Identifier' ||
		target.name === parameter.name ||
		!isUnwritten(sourceCode, target)
	) {
		return null;
	}

	if (element.type === 'Identifier' && element.name === parameter.name) return { name: null };
	if (element.type !== 'MemberExpression' || element.optional) return null;

	const receiver = unwrap(element.object);
	if (receiver.type !== 'Identifier' || receiver.name !== parameter.name) return null;

	const name = propertyName(element.property, element.computed);
	return name === null ? null : { name };
}

/** `S.has(k)` or `S.size`. */
function setUse(wrapper: ESTree.Node): TableUse | null {
	const member = staticMember(wrapper);
	if (member === null) return null;

	const { name, call } = member;
	if (call === null) return name === 'size' ? { kind: 'size' } : null;
	return name === 'has' ? { kind: 'membership' } : null;
}

/** `M.has(k)`, `M.get(k)`, or `M.size`. */
function mapUse(sourceCode: SourceCode, wrapper: ESTree.Node): TableUse | null {
	const member = staticMember(wrapper);
	if (member === null) return null;

	const { name, call } = member;
	if (call === null) return name === 'size' ? { kind: 'size' } : null;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only two `Map` methods look an entry up, so `default` covers every other name.
	switch (name) {
		case 'has':
			return { kind: 'membership' };
		case 'get':
			return resultUse(sourceCode, call.node);
		default:
			return null;
	}
}

/** `O[k]` with a dynamic key, `k in O`, or `Object.hasOwn(O, k)`. */
function objectUse(sourceCode: SourceCode, wrapper: ESTree.Node): TableUse | null {
	const { parent } = wrapper;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only a member, `in`, and `Object.hasOwn` look a key up, so `default` covers the rest.
	switch (parent?.type) {
		case 'MemberExpression':
			return parent.object === wrapper && isDynamicKey(parent) && !isWritten(parent)
				? resultUse(sourceCode, parent)
				: null;
		case 'VariableDeclarator': {
			if (parent.init !== wrapper || parent.id.type !== 'ObjectPattern') return null;

			const property = onlyElement(parent.id.properties);
			return property?.type === 'Property' &&
				property.computed &&
				property.key.type !== 'PrivateIdentifier' &&
				isDynamicProperty(property.key)
				? { kind: 'value' }
				: null;
		}
		case 'BinaryExpression':
			return parent.operator === 'in' && parent.right === wrapper
				? { kind: 'membership' }
				: null;
		case 'CallExpression':
			return isHasOwnCall(sourceCode, parent, wrapper) ? { kind: 'membership' } : null;
		default:
			return null;
	}
}

/**
 * Whether a member reads a key that no literal spells out, as in `O[k]`. A literal key, written as `O.a`, `O['a']`,
 * ``O[`a`]``, `O[-1]`, `O[true]`, or `O[null]`, reads one known entry, as a constant would. A key read through a name,
 * as in `O[K]` or `O[E.A]`, counts as dynamic, even when the name holds a constant.
 */
function isDynamicKey({ computed, property }: ESTree.MemberExpression) {
	return computed && isDynamicProperty(property);
}

function isDynamicProperty(property: ESTree.Expression) {
	const key = unwrap(property);
	return !isCaseLiteral(key) && !isNullLiteral(key);
}

/** The selected payload can be read, destructured, guarded, or called. Keep projections at the use site. */
function resultUse(
	sourceCode: SourceCode,
	lookup: ESTree.Expression | Reference['identifier'],
): ResultUse | null {
	let wrapper = lookup.type === 'Identifier' ? outermostUse(lookup) : outermostWrapper(lookup);
	if (isCallee(wrapper)) return { kind: 'call', receiver: lookup.type === 'MemberExpression' };
	if (isTested(sourceCode, wrapper)) return { kind: 'guard' };

	let projected = false;
	while (true) {
		const { parent } = wrapper;
		if (parent?.type !== 'MemberExpression' || parent.object !== wrapper) break;
		if (isWritten(parent)) return null;
		projected = true;
		wrapper = outermostWrapper(parent);
		if (isCallee(wrapper)) return null;
	}

	const { parent } = wrapper;
	if (parent?.type !== 'VariableDeclarator' || parent.init !== wrapper) return { kind: 'value' };

	const binding = aliasReads(sourceCode, parent);
	if (binding === null || binding.exported) return { kind: 'value' };

	let called = false;
	let readAsValue = projected;
	for (const { identifier } of binding.reads) {
		if (isTypeQueryName(identifier)) continue;

		const use = resultUse(sourceCode, identifier);
		if (use === null) return null;
		switch (use.kind) {
			case 'call':
				called = true;
				break;
			case 'value':
				readAsValue = true;
				break;
			case 'guard':
				break;
		}
	}
	return called && !readAsValue ? { kind: 'call', receiver: false } : { kind: 'value' };
}

/** A local alias must keep the value it received at initialization. */
function aliasReads(sourceCode: SourceCode, declarator: ESTree.VariableDeclarator) {
	const { parent } = declarator;
	if (parent.type !== 'VariableDeclaration') return null;
	switch (parent.kind) {
		case 'const':
			return constReads(sourceCode, declarator);
		case 'let': {
			if (declarator.id.type !== 'Identifier') return null;

			const variable = onlyElement(sourceCode.getDeclaredVariables(declarator));
			return variable === null || !isUnwrittenLocal(variable)
				? null
				: { reads: readsOf(variable), exported: isExportedVariable(variable) };
		}
		case 'var':
		case 'using':
		case 'await using':
			return null;
	}
}

/**
 * The static member that a table read is the object of: its node, its name, and its call as a method with one
 * argument that is no spread, or a `null` call when no such call reads it. Returns `null` for any other read, and for a
 * member that is written.
 */
function staticMember(wrapper: ESTree.Node) {
	const member = tableMember(wrapper);
	return member?.call === null && isWritten(member.node) ? null : member;
}

/**
 * Whether `A.indexOf(k)` only tests membership, or reads a position. It tests membership when it is compared with
 * `-1` for equality, or by `> -1`, `<= -1`, `>= 0`, or `< 0`, on either side. Any other use reads the position.
 */
function positionUse(call: ESTree.CallExpression) {
	const wrapper = outermostWrapper(call);
	const { parent } = wrapper;
	if (parent.type !== 'BinaryExpression') return 'value';

	let bound: number | null;
	let operator: ESTree.BinaryOperator;
	if (parent.left === wrapper) {
		bound = boundValue(parent.right);
		({ operator } = parent);
	} else {
		bound = boundValue(parent.left);
		operator = mirrored(parent.operator);
	}
	return bound !== null && testsMembership(operator, bound) ? 'membership' : 'value';
}

/** The number that a comparison operand spells out: a number literal or a negated one, or `null` for anything else. */
function boundValue(node: ESTree.Expression | ESTree.PrivateIdentifier) {
	if (node.type === 'UnaryExpression') return negatedNumber(node);
	return node.type === 'Literal' && typeof node.value === 'number' ? node.value : null;
}

/** The operator that gives the same result with its operands swapped. */
function mirrored(operator: ESTree.BinaryOperator) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only the order comparisons change when mirrored, so `default` covers the rest.
	switch (operator) {
		case '<':
			return '>';
		case '>':
			return '<';
		case '<=':
			return '>=';
		case '>=':
			return '<=';
		default:
			return operator;
	}
}

/** Whether `A.indexOf(k) <operator> <bound>`, with the call on the left, tests only whether `k` is in `A`. */
function testsMembership(operator: ESTree.BinaryOperator, bound: number) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only comparisons can test a found position, so `default` covers the rest.
	switch (operator) {
		case '===':
		case '!==':
		case '==':
		case '!=':
		case '>':
		case '<=':
			return bound === -1;
		case '>=':
		case '<':
			return bound === 0;
		default:
			return false;
	}
}

/**
 * Whether an expression is only tested: as the test of an `if`, a loop, or a conditional, the operand of `!`, the left
 * operand of `&&`, compared with `null` or `undefined`, or read by a `typeof` that is compared with a string.
 */
function isTested(sourceCode: SourceCode, wrapper: ESTree.Node) {
	const { parent } = wrapper;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only tests and comparisons with a nullish value or a type name only test a value, so `default` covers the rest.
	switch (parent?.type) {
		case 'IfStatement':
		case 'WhileStatement':
		case 'DoWhileStatement':
		case 'ForStatement':
		case 'ConditionalExpression':
			return parent.test === wrapper;
		case 'UnaryExpression':
			// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Other unary operators consume the value.
			switch (parent.operator) {
				case '!':
					return true;
				case 'typeof':
					return isComparedWithString(parent);
				default:
					return false;
			}
		case 'LogicalExpression':
			return parent.operator === '&&' && parent.left === wrapper;
		case 'BinaryExpression': {
			const other = parent.left === wrapper ? parent.right : parent.left;
			return (
				isEquality(parent.operator) &&
				other.type !== 'PrivateIdentifier' &&
				absenceKind(sourceCode, other) !== null
			);
		}
		default:
			return false;
	}
}

/** Whether a `typeof` is compared with a string literal, as in `typeof h === 'function'`. */
function isComparedWithString(typeofExpression: ESTree.UnaryExpression) {
	const { parent } = typeofExpression;
	if (parent.type !== 'BinaryExpression' || !isEquality(parent.operator)) return false;

	const other = parent.left === typeofExpression ? parent.right : parent.left;
	return other.type === 'Literal' && typeof other.value === 'string';
}

/**
 * Whether a member is written, which a `switch` cannot replace: assigned, as a destructuring target too, the target of
 * a `for (const key in object)` or `for (const item of items)` loop, updated, or deleted.
 */
function isWritten(member: ESTree.MemberExpression) {
	const wrapper = outermostWrapper(member);
	const { parent } = wrapper;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only assignments, patterns, loop targets, updates, and `delete` write a member, so `default` covers the rest.
	switch (parent.type) {
		case 'AssignmentExpression':
		case 'AssignmentPattern':
		case 'ForInStatement':
		case 'ForOfStatement':
			return parent.left === wrapper;
		case 'ArrayPattern':
		case 'RestElement':
		case 'UpdateExpression':
			return true;
		case 'Property':
			return parent.value === wrapper && parent.parent.type === 'ObjectPattern';
		case 'UnaryExpression':
			return parent.operator === 'delete';
		default:
			return false;
	}
}

/** Whether a call is `Object.hasOwn(table, key)` of the global `Object`, with the table as its first argument. */
function isHasOwnCall(
	sourceCode: SourceCode,
	{ callee, arguments: [object, key, ...rest] }: ESTree.CallExpression,
	table: ESTree.Node,
) {
	if (object !== table || typeof key === 'undefined' || rest.length > 0) return false;

	const target = methodTarget(callee);
	return target?.name === 'hasOwn' && isGlobal(sourceCode, target.object, 'Object');
}
