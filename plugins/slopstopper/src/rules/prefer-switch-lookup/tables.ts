import type { ESTree, SourceCode, Reference } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { assertDefined } from '#assert.ts';
import {
	constInitializer,
	onlyDefinition,
	type BindingIndex,
	isNeverReassigned,
} from '#ast/bindings.ts';
import { isCaseLiteral } from '#ast/case-comparand.ts';
import { caseLabelsOf, frozenValue, type TableShape, type ListShape } from '#ast/case-list.ts';
import { type CaseComparand, unwrap } from '#ast/discriminant.ts';
import { functionOf } from '#ast/functions.ts';
import { isNullLiteral, negatedNumber } from '#ast/literals.ts';
import { outermostUse } from '#ast/members.ts';
import { propertyName } from '#ast/property-keys.ts';

import type { TableUse } from './uses.ts';

interface InitializedMap {
	kind: 'map';
	entries: number;
	values: ESTree.Expression[];
}

export type LookupShape = TableShape | InitializedMap;

/** Only consecutive sibling writes before all reads can act as a Map initializer. */
export function initializedMap(
	sourceCode: SourceCode,
	isCaseComparand: CaseComparand,
	declaration: ESTree.VariableDeclaration,
	reads: readonly Reference[],
) {
	if (declaration.declarations.length !== 1) return null;

	let previous: ESTree.Statement = declaration;
	const values: ESTree.Expression[] = [];
	for (const { identifier } of reads) {
		const receiver = outermostUse(identifier);
		const member = receiver.parent;
		if (
			member?.type !== 'MemberExpression' ||
			member.object !== receiver ||
			propertyName(member.property, member.computed) !== 'set'
		) {
			break;
		}

		const call = member.parent;
		if (
			call.type !== 'CallExpression' ||
			call.callee !== member ||
			call.parent.type !== 'ExpressionStatement'
		) {
			return null;
		}

		const statement = call.parent;
		const token = sourceCode.getTokenBefore(statement);
		if (statement.parent !== declaration.parent || token?.range[1] !== previous.range[1]) {
			return null;
		}

		const pair = pairOf(call.arguments);
		if (pair === null || !isCaseComparand(pair.key)) return null;

		values.push(pair.value);
		previous = statement;
	}

	if (values.length < 2 || values.length === reads.length) return null;

	const remaining = reads.slice(values.length);
	const { variableScope } = sourceCode.getScope(declaration);
	for (const { identifier, from } of remaining) {
		if (identifier.range[0] < previous.range[1] || from.variableScope !== variableScope) {
			return null;
		}
	}

	const shape: InitializedMap = { kind: 'map', entries: values.length, values };
	return { shape, remaining };
}

/** Collects payloads after proving that the applicable selector can name each case. */
export function tableValuesOf(
	sourceCode: SourceCode,
	isCaseComparand: CaseComparand,
	shape: LookupShape,
	uses: readonly TableUse[],
	exported: boolean,
) {
	const values: ESTree.Expression[] = [];
	switch (shape.kind) {
		case 'array':
			return arrayValues(sourceCode, isCaseComparand, shape, uses, exported);
		case 'set':
			return caseLabelsOf(isCaseComparand, shape.list);
		case 'map':
			if ('values' in shape) return shape.values;
			for (const element of shape.list.elements) {
				const entry = expressionElement(element);
				if (entry?.type !== 'ArrayExpression') return null;

				const pair = pairOf(entry.elements);
				if (pair === null || !isCaseComparand(pair.key)) return null;
				values.push(pair.value);
			}
			return values;
		case 'object':
			for (const property of shape.list.properties) {
				if (property.type !== 'Property' || !isDataKey(isCaseComparand, property)) {
					return null;
				}
				values.push(unwrap(property.value));
			}
			return values;
	}
}

/** Indexed lookups select a dense tuple by position. Searches select entries by value or by an own data key. */
function arrayValues(
	sourceCode: SourceCode,
	isCaseComparand: CaseComparand,
	{ list }: ListShape,
	uses: readonly TableUse[],
	exported: boolean,
) {
	const selectors = new Set<string>();
	let indexed = false;
	let primitive = false;
	let requireFrozenRows = exported;
	for (const use of uses) {
		if (use.selection === 'index') indexed = true;
		if (use.kind === 'includes' || use.selection === 'entry') primitive = true;
		if (use.selection !== 'predicate') continue;
		if (use.field === null) primitive = true;
		else selectors.add(use.field);
		if (use.exposesRow) requireFrozenRows = true;
	}

	if (indexed && (primitive || selectors.size > 0)) return null;

	if (primitive) return selectors.size === 0 ? caseLabelsOf(isCaseComparand, list) : null;

	const values: ESTree.Expression[] = [];
	for (const element of list.elements) {
		const value = expressionElement(element);
		if (value === null) return null;
		if (
			selectors.size > 0 &&
			!hasSelectorKeys(sourceCode, isCaseComparand, value, selectors, requireFrozenRows)
		) {
			return null;
		}
		values.push(value);
	}
	return values;
}

/** A row predicate can only read own, stable data. Spreads and computed names could replace the selector property. */
function hasSelectorKeys(
	sourceCode: SourceCode,
	isCaseComparand: CaseComparand,
	node: ESTree.Expression,
	selectors: ReadonlySet<string>,
	requireFrozen: boolean,
) {
	if (requireFrozen && node.type !== 'CallExpression') return false;

	const row = node.type === 'CallExpression' ? frozenValue(sourceCode, node) : node;
	if (row?.type !== 'ObjectExpression') return false;

	const keys = new Map<string, ESTree.Expression>();
	for (const property of row.properties) {
		if (property.type !== 'Property' || property.kind !== 'init') return false;

		const name = propertyName(property.key, property.computed);
		if (name === null || name === '__proto__') return false;
		if (selectors.has(name)) keys.set(name, unwrap(property.value));
	}
	return keys.size === selectors.size && [...keys.values()].every(key => isCaseComparand(key));
}

/** A static or constant computed data key. The literal prototype setter changes lookup semantics. */
function isDataKey(
	isCaseComparand: CaseComparand,
	{ kind, key, computed }: ESTree.ObjectMethodProperty | ESTree.ObjectProperty,
) {
	if (kind !== 'init') return false;

	const name = propertyName(key, computed);
	return name === null
		? computed && key.type !== 'PrivateIdentifier' && isCaseComparand(unwrap(key))
		: computed || name !== '__proto__';
}

/** A primitive literal can move into a case without redoing an initializer or creating a new identity. */
export function requiresSnapshot(node: ESTree.Expression) {
	return !isCaseLiteral(node) && !isNullLiteral(node);
}

/** Without a visible call, require distinct static keys and positive evidence for every function. */
export function isFunctionTable(bindings: BindingIndex, { properties }: ESTree.ObjectExpression) {
	const names = new Set<string>();
	for (const property of properties) {
		if (property.type !== 'Property' || property.kind !== 'init') return false;

		const { key, computed } = property;
		if (key.type === 'PrivateIdentifier') return false;

		const name = staticKey(unwrap(key), computed);
		if (name === null || names.has(name)) return false;
		if (name === '__proto__' && !computed && !property.method && !property.shorthand) {
			return false;
		}

		const fn = knownFunction(bindings, unwrap(property.value));
		if (fn === null) return false;
		// A method can mutate or expose its table through the receiver without naming the binding.
		if (
			fn.type !== 'ArrowFunctionExpression' &&
			bindings.sourceCode.getText(fn).includes('this') &&
			bindings.sourceCode
				.getTokens(fn)
				.some(token => token.type === 'Keyword' && token.value === 'this')
		) {
			return false;
		}
		names.add(name);
	}
	return true;
}

function staticKey(key: ESTree.Expression, computed: boolean) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Other expressions cannot prove a static key.
	switch (key.type) {
		case 'Identifier':
			return computed ? null : key.name;
		case 'Literal':
			return 'regex' in key ? null : String(key.value);
		case 'TemplateLiteral': {
			const { value } = assertDefined(key.quasis[0]);
			return key.expressions.length === 0 ? value.cooked : null;
		}
		case 'UnaryExpression': {
			const negative = negatedNumber(key);
			return negative === null ? null : String(negative);
		}
		default:
			return null;
	}
}

function knownFunction(bindings: BindingIndex, value: ESTree.Expression) {
	if (value.type !== 'Identifier') return functionOf(value);

	const variable = bindings.resolve(value);
	if (variable === null || !isNeverReassigned(variable)) return null;

	// Overload signatures share the implementation's binding.
	const definition = onlyElement(
		variable.defs.filter(({ node }) => node.type !== 'TSDeclareFunction'),
	);
	if (definition === null) return null;
	if (definition.node.type === 'FunctionDeclaration') return definition.node;

	const init = constInitializer(definition);
	return init === null ? null : functionOf(unwrap(init));
}

/** Whether every payload can be a handler. Known nonfunctions make the dispatch ambiguous. */
export function holdsHandlers(sourceCode: SourceCode, values: readonly ESTree.Expression[]) {
	return values.every(value => isHandler(sourceCode, value));
}

/** The key and value of a Map entry written as a dense pair, with optional type wrappers. */
function pairOf(elements: ESTree.ArrayExpression['elements']) {
	if (elements.length !== 2) return null;

	const [key, value] = elements;
	const keyNode = expressionElement(assertDefined(key));
	const valueNode = expressionElement(assertDefined(value));
	return keyNode === null || valueNode === null ? null : { key: keyNode, value: valueNode };
}

function expressionElement(element: ESTree.ArrayExpression['elements'][number]) {
	return element === null || element.type === 'SpreadElement' ? null : unwrap(element);
}

/** Names and computed values can hold handlers even when syntax does not identify the function. */
function isHandler(sourceCode: SourceCode, node: ESTree.Expression) {
	if (node.type !== 'Identifier') return !isNonFunction(node);

	const definition = onlyDefinition(sourceCode, node);
	if (definition?.node.type === 'ClassDeclaration') return false;

	const init = definition === null ? null : constInitializer(definition);
	return init === null || !isNonFunction(unwrap(init));
}

/** Expressions whose syntax proves that they cannot supply a handler. */
function isNonFunction(node: ESTree.Expression) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only known nonfunction expressions can rule out dispatch.
	switch (node.type) {
		case 'Literal':
		case 'TemplateLiteral':
		case 'UnaryExpression':
		case 'BinaryExpression':
		case 'ObjectExpression':
		case 'ArrayExpression':
		case 'ClassExpression':
			return true;
		default:
			return false;
	}
}
