import type { ESTree, SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { isGlobal } from '#ast/bindings.ts';
import { type CaseComparand, unwrap } from '#ast/discriminant.ts';
import { methodTarget } from '#ast/known-arrays.ts';
import { outermostWrapper } from '#ast/members.ts';
import { propertyName } from '#ast/property-keys.ts';

interface ObjectShape {
	kind: 'object';
	list: ESTree.ObjectExpression;
	entries: number;
	frozen: boolean;
}

export interface ListShape {
	kind: 'array' | 'set' | 'map';
	list: ESTree.ArrayExpression;
	entries: number;
	frozen: boolean;
}

/** The literal that lists the entries in a lookup container. */
export type TableShape = ObjectShape | ListShape;

export type TableKind = TableShape['kind'];

export interface UnaryMethod {
	node: ESTree.CallExpression;
	argument: ESTree.Expression;
}

/** A static table member and its single-argument invocation, if any. The receiver includes its wrappers. */
export function tableMember(receiver: ESTree.Node) {
	const { parent } = receiver;
	if (parent?.type !== 'MemberExpression' || parent.object !== receiver) return null;

	const name = propertyName(parent.property, parent.computed);
	return name === null ? null : { node: parent, name, call: methodCall(parent) };
}

function methodCall(member: ESTree.MemberExpression): UnaryMethod | null {
	const wrapper = outermostWrapper(member);
	const { parent } = wrapper;
	if (parent.type !== 'CallExpression' || parent.callee !== wrapper) return null;

	const argument = soleArgument(parent);
	return argument === null ? null : { node: parent, argument };
}

/** The nonempty literal entries of an object, array, or intrinsic keyed collection. */
export function tableShapeOf(
	sourceCode: SourceCode,
	unwrapped: ESTree.Expression,
): TableShape | null {
	const frozen = unwrapped.type === 'CallExpression';
	const node = frozen ? frozenValue(sourceCode, unwrapped) : unwrapped;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only literal containers and keyed collections hold a finite table.
	switch (node?.type) {
		case 'ArrayExpression':
			return listShape('array', node, frozen);
		case 'ObjectExpression': {
			const entries = node.properties.length;
			return entries === 0 ? null : { kind: 'object', list: node, entries, frozen };
		}
		case 'NewExpression': {
			if (frozen) return null;

			const name = globalCollectionName(sourceCode, node);
			if (name === null) return null;

			const argument = soleArgument(node);
			if (argument === null) return null;

			const list = caseListOf(sourceCode, argument);
			return list === null ? null : listShape(name === 'Map' ? 'map' : 'set', list, false);
		}
		default:
			return null;
	}
}

function listShape(kind: ListShape['kind'], list: ESTree.ArrayExpression, frozen: boolean) {
	const entries = list.elements.length;
	return entries === 0 ? null : { kind, list, entries, frozen };
}

export function globalCollectionName(sourceCode: SourceCode, { callee }: ESTree.NewExpression) {
	if (callee.type !== 'Identifier') return null;
	switch (callee.name) {
		case 'Set':
		case 'Map':
			return sourceCode.isGlobalReference(callee) ? callee.name : null;
		default:
			return null;
	}
}

/** Literal entries shared by branch membership tests and standalone table lookups. */
function caseListOf(sourceCode: SourceCode, node: ESTree.Expression) {
	const list = node.type === 'CallExpression' ? frozenValue(sourceCode, node) : node;
	return list?.type === 'ArrayExpression' ? list : null;
}

/** The argument of the global Object.freeze, stripped of type wrappers. */
export function frozenValue(sourceCode: SourceCode, call: ESTree.CallExpression) {
	const target = methodTarget(call.callee);
	return target?.name === 'freeze' && isGlobal(sourceCode, target.object, 'Object')
		? soleArgument(call)
		: null;
}

/** Return the only ordinary argument, with all type wrappers removed. */
function soleArgument({ arguments: args }: ESTree.NewExpression | ESTree.CallExpression) {
	const argument = onlyElement(args);
	return argument === null || argument.type === 'SpreadElement' ? null : unwrap(argument);
}

/** Parse a nonempty array into case labels, rejecting holes and spreads. */
export function caseLabelsOf(isCaseComparand: CaseComparand, { elements }: ESTree.ArrayExpression) {
	const result: ESTree.Expression[] = [];
	for (const element of elements) {
		if (element === null || element.type === 'SpreadElement') return null;

		const value = unwrap(element);
		if (!isCaseComparand(value)) return null;
		result.push(value);
	}
	return result;
}
