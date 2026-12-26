import type { ESTree, Variable } from '@oxlint/plugins';

import { constInitializer, unwrittenDefinition } from '#ast/bindings.ts';
import { type CaseComparand, caseSide, operandKey, unwrap } from '#ast/discriminant.ts';
import { functionOf } from '#ast/functions.ts';
import { absenceComparison } from '#ast/literals.ts';
import { settlingOperator } from '#ast/logical-operands.ts';
import { isEquality, isInequality, isStrictEquality } from '#ast/operators.ts';

import type { Path, PathIndex } from './paths.ts';

export type RuntimeFunction = ESTree.Function | ESTree.ArrowFunctionExpression;

/** An expression that is known to be truthy or falsy. */
export interface Condition {
	readonly node: ESTree.Expression;
	readonly holds: boolean;
}

/** A test for a missing value. Loose equality covers both sentinels. */
interface AbsenceTest {
	readonly kind: 'absence';
	readonly sentinel: 'null' | 'undefined' | 'both';
}

/** A test for one case value. The key also tells a `typeof` test apart. */
interface CaseTest {
	readonly kind: 'case';
	readonly key: string;
}

export type Test = AbsenceTest | CaseTest;

/** A comparison that TypeScript narrows by. */
export interface Comparison {
	readonly node: ESTree.Expression;
	readonly subject: ESTree.Expression;
	readonly path: Path;
	readonly test: Test;
	/** The comparison is an equality. */
	readonly equal: boolean;
}

/** The conditions that must all hold for a function to return `outcome`, or `null` when no such list exists. */
export function returnConditions(paths: PathIndex, { body }: RuntimeFunction, outcome: boolean) {
	if (body === null) return null;
	if (body.type !== 'BlockStatement') return conditionsOf(paths, body, outcome);

	const conditions: Condition[] = [];
	const { body: statements } = body;
	for (const [index, statement] of statements.entries()) {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Any other statement does more than decide a boolean.
		switch (statement.type) {
			case 'VariableDeclaration':
				if (statement.kind !== 'const') return null;
				break;
			case 'IfStatement': {
				const { test, consequent, alternate } = statement;
				const exit = alternate === null ? literalReturn(consequent) : null;
				if (exit === null) return null;
				if (exit !== outcome) {
					conditions.push(...conditionsOf(paths, test, false));
					break;
				}

				// Only this guard can produce the outcome when the rest of the function returns the opposite.
				const rest = statements[index + 1];
				if (typeof rest === 'undefined' || literalReturn(rest) !== !outcome) return null;
				conditions.push(...conditionsOf(paths, test, true));
				return conditions;
			}
			case 'ReturnStatement': {
				const { argument } = statement;
				if (argument === null) return null;

				const literal = literalReturn(statement);
				if (literal === null) conditions.push(...conditionsOf(paths, argument, outcome));
				else if (literal !== outcome) return null;
				return conditions;
			}
			default:
				return null;
		}
	}
	return null;
}

/** The conditions that must all hold for an expression to be truthy or falsy. */
export function conditionsOf(paths: PathIndex, expression: ESTree.Expression, outcome: boolean) {
	const conditions: Condition[] = [];
	// A named test adds nothing the second time. A test that reads itself would never end.
	const visited = { true: new Set<Variable>(), false: new Set<Variable>() };
	collect(expression, outcome);
	return conditions;

	function collect(value: ESTree.Expression, holds: boolean) {
		const node = unwrap(value);
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Every other expression is one condition.
		switch (node.type) {
			case 'UnaryExpression':
				if (node.operator !== '!') break;
				collect(node.argument, !holds);
				return;
			case 'LogicalExpression':
				if (node.operator !== settlingOperator(holds)) break;
				collect(node.left, holds);
				collect(node.right, holds);
				return;
			case 'Identifier': {
				const variable = paths.bindings.resolve(node);
				const test = variable === null ? null : testOf(variable);
				if (variable === null || test === null) break;

				const seen = holds ? visited.true : visited.false;
				if (seen.has(variable)) return;
				seen.add(variable);
				collect(test, holds);
				return;
			}
			default:
				break;
		}
		conditions.push({ node, holds });
	}
}

/** The test that a `const` names, as in `const ready = value !== null && enabled`. */
function testOf(variable: Variable) {
	const definition = unwrittenDefinition(variable);
	const initializer = definition === null ? null : constInitializer(definition);
	if (initializer === null) return null;

	const node = unwrap(initializer);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these expressions spell out a test.
	switch (node.type) {
		case 'BinaryExpression':
		case 'LogicalExpression':
		case 'UnaryExpression':
			return node;
		default:
			return null;
	}
}

/** The boolean literal that a statement returns, or `null` for any other statement. */
function literalReturn(statement: ESTree.Directive | ESTree.Statement): boolean | null {
	if (statement.type === 'BlockStatement') {
		const [only, ...rest] = statement.body;
		return typeof only === 'undefined' || rest.length > 0 ? null : literalReturn(only);
	}
	return statement.type === 'ReturnStatement' &&
		statement.argument?.type === 'Literal' &&
		typeof statement.argument.value === 'boolean'
		? statement.argument.value
		: null;
}

/** The comparison that proves a value is present or matches a case, or `null` when the condition proves neither. */
export function proofOf(
	paths: PathIndex,
	isCaseComparand: CaseComparand,
	{ node, holds }: Condition,
) {
	const comparison = comparisonOf(paths, isCaseComparand, node);
	return comparison === null ||
		(comparison.equal === holds) === (comparison.test.kind === 'absence')
		? null
		: comparison;
}

/** A key that two members of a class share when they test the same condition on `this` and their parameters. */
export function conditionKey(
	paths: PathIndex,
	isCaseComparand: CaseComparand,
	{ node, holds }: Condition,
) {
	const comparison = comparisonOf(paths, isCaseComparand, node);
	if (comparison === null) {
		const key = expressionKey(paths, node);
		return key === null ? null : `${holds ? '' : '!'}${key}`;
	}

	const { path, test, equal } = comparison;
	const key = pathKey(path);
	const expected = test.kind === 'absence' ? test.sentinel : `case ${test.key}`;
	return key === null ? null : `${key} ${equal === holds ? 'is' : 'is not'} ${expected}`;
}

export function comparisonOf(
	paths: PathIndex,
	isCaseComparand: CaseComparand,
	node: ESTree.Expression,
): Comparison | null {
	if (
		node.type !== 'BinaryExpression' ||
		node.left.type === 'PrivateIdentifier' ||
		!isEquality(node.operator)
	) {
		return null;
	}

	const { sourceCode } = paths.bindings;
	const { operator } = node;
	const left = unwrap(node.left);
	const right = unwrap(node.right);
	const equal = !isInequality(operator);
	const absence =
		absenceComparison(sourceCode, left, right) ?? absenceComparison(sourceCode, right, left);
	if (absence !== null) {
		const { target: subject, kind } = absence;
		const path = paths.of(subject);
		if (path === null) return null;

		// Loose equality on the text of `typeof` still tells `null` and `undefined` apart.
		const isDirect = subject === left || subject === right;
		const sentinel = isDirect && !isStrictEquality(operator) ? 'both' : kind;
		return { node, subject, path, test: { kind: 'absence', sentinel }, equal };
	}

	if (!isStrictEquality(operator)) return null;

	const side = caseSide(isCaseComparand, equal ? '===' : '!==', node);
	const value = side === null ? null : operandKey(side.comparand);
	if (side === null || value === null) return null;

	const discriminant = unwrap(side.node);
	const isTypeof = discriminant.type === 'UnaryExpression' && discriminant.operator === 'typeof';
	const subject = isTypeof ? unwrap(discriminant.argument) : discriminant;
	const path = paths.of(subject);
	if (path === null) return null;

	const key = isTypeof ? `typeof ${value}` : value;
	return { node, subject, path, test: { kind: 'case', key }, equal };
}

function expressionKey(paths: PathIndex, expression: ESTree.Expression): string | null {
	const node = unwrap(expression);
	const path = paths.of(node);
	if (path !== null) return pathKey(path);

	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these forms have a comparable key.
	switch (node.type) {
		case 'Literal':
			return operandKey(node);
		case 'BinaryExpression': {
			if (node.left.type === 'PrivateIdentifier') return null;

			const left = expressionKey(paths, node.left);
			const right = expressionKey(paths, node.right);
			return left === null || right === null ? null : `(${left} ${node.operator} ${right})`;
		}
		case 'CallExpression': {
			if (node.callee.type === 'Super') return null;

			const keys = [expressionKey(paths, node.callee)];
			for (const argument of node.arguments) {
				keys.push(
					argument.type === 'SpreadElement' ? null : expressionKey(paths, argument),
				);
			}
			return keys.includes(null) ? null : `call(${keys.join(', ')})`;
		}
		default:
			return null;
	}
}

/** Members share `this` and the position of a parameter. They share no local variable. */
function pathKey({ root, keys }: Path) {
	if (root.type === 'ClassBody') return ['this', ...keys].join('.');

	const owner = root.parent === null ? null : functionOf(root.parent);
	const index = owner === null ? null : argumentIndex(owner, root);
	return index === null ? null : [`parameter ${index}`, ...keys].join('.');
}

/** The position of a parameter among the arguments of a call, or `null` when the node is no parameter. */
export function argumentIndex({ params }: RuntimeFunction, node: ESTree.Node) {
	let index = 0;
	for (const param of params) {
		if (param === node) return index;
		// TypeScript erases the `this` parameter.
		if (param.type !== 'Identifier' || param.name !== 'this') ++index;
	}
	return null;
}
