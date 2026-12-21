import type { ESTree, SourceCode, Variable } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import {
	constInitializer,
	isExportedVariable,
	isValueUse,
	type BindingIndex,
} from '#ast/bindings.ts';
import { caseLabelsOf, tableMember, tableShapeOf } from '#ast/case-list.ts';
import {
	type CaseComparand,
	caseSide,
	discriminantKey,
	operandKey,
	unwrap,
} from '#ast/discriminant.ts';
import { leadingOperand, logicalOperands } from '#ast/logical-operands.ts';
import { outermostUse } from '#ast/members.ts';

export interface CaseTest {
	readonly discriminant: ESTree.Expression;
	readonly key: string;
	readonly comparands: ESTree.Expression[];
	readonly values: Set<string>;
	readonly condition: ESTree.LogicalExpression | null;
	membership: boolean;
	singleValue: string | null;
}

/** The labels of a named collection are shared by all its membership calls in this file. */
export class CaseTests {
	readonly #collections = new Map<Variable, ParsedCollection>();
	readonly bindings: BindingIndex;
	readonly isCaseComparand: CaseComparand;

	constructor(bindings: BindingIndex, isCaseComparand: CaseComparand) {
		this.bindings = bindings;
		this.isCaseComparand = isCaseComparand;
	}

	/** Parse one test into distinct labels, plus any condition that must still run after a match. */
	parse(test: ESTree.Expression): CaseTest | null {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only comparisons, their groups, and membership calls name cases.
		switch (test.type) {
			case 'BinaryExpression':
			case 'CallExpression':
			case 'LogicalExpression':
				break;
			default:
				return null;
		}

		const condition = test.type === 'LogicalExpression' && test.operator === '&&' ? test : null;
		const leading = condition === null ? test : leadingOperand(condition, '&&');
		const alternatives = logicalOperands(leading, '||');
		let result: CaseTest | null = null;
		for (const alternative of alternatives) {
			const part =
				alternative.type === 'CallExpression'
					? this.#membership(alternative)
					: comparisonOf(this.isCaseComparand, alternative);
			if (part === null) return null;
			if (result === null) {
				result = {
					discriminant: part.discriminant,
					key: part.key,
					comparands: [],
					condition,
					values: new Set<string>(),
					membership: false,
					singleValue: null,
				};
			} else if (part.key !== result.key) {
				return null;
			}

			result.membership ||= part.membership;
			for (const comparand of part.comparands) {
				result.comparands.push(comparand);
				const value = operandKey(comparand);
				result.singleValue = result.comparands.length === 1 ? value : null;
				if (value === null) continue;
				if (result.values.has(value)) return null;
				result.values.add(value);
			}
		}
		return result;
	}

	#membership({ callee: expression }: ESTree.CallExpression) {
		const callee = unwrap(expression);
		if (callee.type !== 'MemberExpression') return null;

		const method = tableMember(callee.object);
		if (method === null) return null;
		switch (method.name) {
			case 'includes':
			case 'has':
				break;
			default:
				return null;
		}

		if (method.call === null) return null;

		const { argument } = method.call;
		const key = discriminantKey(argument);
		if (key === null) return null;

		const receiver = unwrap(callee.object);
		const collection =
			receiver.type === 'Identifier'
				? this.#localCollection(receiver)
				: collectionOf(this.bindings.sourceCode, this.isCaseComparand, receiver);
		return collection === null || collection.method !== method.name
			? null
			: { discriminant: argument, key, comparands: collection.comparands, membership: true };
	}

	/** A local collection has one initializer and every value use must be a membership call. */
	#localCollection(identifier: ESTree.IdentifierReference) {
		const variable = this.bindings.resolve(identifier);
		if (variable === null) return null;

		const known = this.#collections.get(variable);
		if (typeof known !== 'undefined') return known;

		const result = parseCollection(this.bindings.sourceCode, this.isCaseComparand, variable);
		this.#collections.set(variable, result);
		return result;
	}
}

type ParsedCollection = ReturnType<typeof parseCollection>;

function parseCollection(
	sourceCode: SourceCode,
	isCaseComparand: CaseComparand,
	variable: Variable,
) {
	const definition = onlyElement(variable.defs);
	if (definition === null) return null;

	const initializer = constInitializer(definition);
	if (initializer === null) return null;

	const collection = collectionOf(sourceCode, isCaseComparand, unwrap(initializer));
	if (collection === null || isExportedVariable(variable)) return null;

	for (const reference of variable.references) {
		if (reference.init) continue;
		if (reference.isWrite()) return null;
		if (!isValueUse(reference)) continue;
		if (initializer.range[1] > reference.identifier.range[0]) return null;

		const member = tableMember(outermostUse(reference.identifier));
		if (member?.name !== collection.method || member.call === null) return null;
	}
	return collection;
}

function collectionOf(
	sourceCode: SourceCode,
	isCaseComparand: CaseComparand,
	value: ESTree.Expression,
) {
	const shape = tableShapeOf(sourceCode, value);
	if (shape === null) return null;
	switch (shape.kind) {
		case 'array':
		case 'set': {
			const comparands = caseLabelsOf(isCaseComparand, shape.list);
			return comparands === null
				? null
				: { method: shape.kind === 'array' ? 'includes' : 'has', comparands };
		}
		case 'map':
		case 'object':
			return null;
	}
}

function comparisonOf(isCaseComparand: CaseComparand, expression: ESTree.Expression) {
	const side = caseSide(isCaseComparand, '===', expression);
	return side === null
		? null
		: {
				discriminant: side.node,
				key: side.key,
				comparands: [side.comparand],
				membership: false,
			};
}
