import type { ESTree } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { negatedNumber } from '#ast/literals.ts';
import { leadingOperand, logicalOperands } from '#ast/logical-operands.ts';
import { propertyName } from '#ast/property-keys.ts';

/** A contiguous run of operands in a logical chain that each compare one shared discriminant. */
interface EqualityRun {
	guarded: boolean;
	first: ESTree.Expression;
	last: ESTree.Expression;
	count: number;
	discriminant: ESTree.Expression;
	key: string;
}

/** One side of a comparison against a case comparand (see `caseSide`). */
export interface CaseSide {
	node: ESTree.Expression;
	key: string;
	comparand: ESTree.Expression;
}

/**
 * Whether an expression is a comparand that a `switch` case can name, such as a literal or a constant. The rules build
 * one per file (see `caseComparandsOf`), so that these helpers stay pure on the AST.
 */
export type CaseComparand = (node: ESTree.Expression) => boolean;

/**
 * Finds every run of two or more contiguous `||` operands that compare one shared discriminant with `===` against a
 * case comparand (see `caseSide`). An operand that compares another discriminant ends the run and may start the next one.
 */
export function equalityRuns(isCaseComparand: CaseComparand, chain: ESTree.LogicalExpression) {
	const operands = logicalOperands(chain, '||');
	const runs: EqualityRun[] = [];
	let run: EqualityRun | null = null;
	const values = new Set<string>();
	for (const operand of operands) {
		const leading = leadingOperand(operand, '&&');
		const side = caseSide(isCaseComparand, '===', leading);
		if (run !== null && (side === null || side.key !== run.key)) {
			if (run.count >= 2) runs.push(run);
			run = null;
			values.clear();
		}
		if (side === null) continue;

		run ??= {
			first: operand,
			last: operand,
			guarded: false,
			count: 0,
			discriminant: side.node,
			key: side.key,
		};
		run.last = operand;
		run.guarded ||= leading !== operand;

		const value = operandKey(side.comparand);
		if (value !== null) {
			if (values.has(value)) continue;
			values.add(value);
		}
		++run.count;
	}

	if (run !== null && run.count >= 2) runs.push(run);
	return runs;
}

/**
 * Whether every operand compares one shared discriminant with `operator` against a case comparand (see `caseSide`): an
 * `===` run that `prefer-switch-lookup` reports, or a `!==` chain that De Morgan's law turns into one.
 */
export function isCaseChain(
	isCaseComparand: CaseComparand,
	operator: '===' | '!==',
	operands: ESTree.Expression[],
) {
	let key: string | null = null;
	for (const operand of operands) {
		const side = caseSide(isCaseComparand, operator, operand);
		if (side === null || (key !== null && side.key !== key)) return false;
		({ key } = side);
	}
	return true;
}

/**
 * The sides of a comparison with `operator` against a case comparand: the discriminant `node` with its reference
 * `key`, and the `comparand` that a `switch` case names. Checks the right side first. Returns `null` when the node is no
 * comparison with `operator`, when neither side is a case comparand, so comparisons against `null`, `undefined`, and
 * other references guard or narrow values instead of selecting a case, or when the discriminant has no reference key.
 */
export function caseSide(
	isCaseComparand: CaseComparand,
	operator: '===' | '!==',
	test: ESTree.Expression,
) {
	if (test.type !== 'BinaryExpression' || test.operator !== operator) return null;

	const { left, right } = test;
	// The reference keys come first because they are cheaper than a case comparand check, which may ask the type checker.
	const leftTarget = unwrap(left);
	const rightTarget = unwrap(right);
	const leftKey = discriminantKey(leftTarget);
	if (leftKey !== null && isCaseComparand(rightTarget)) {
		return { node: left, key: leftKey, comparand: right } satisfies CaseSide;
	}

	// A right comparand makes the left side the discriminant, so a left side without a key leaves no case side.
	const rightKey = discriminantKey(rightTarget);
	if (rightKey === null || (leftKey === null && isCaseComparand(rightTarget))) return null;
	return isCaseComparand(leftTarget)
		? ({ node: right, key: rightKey, comparand: left } satisfies CaseSide)
		: null;
}

/** Broader than a reference. Equal syntax alone never proves that repeated evaluation is safe. */
export function discriminantKey(target: ESTree.Expression): string | null {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these derived expressions extend reference keys.
	switch (target.type) {
		case 'UnaryExpression': {
			if (target.operator !== 'typeof') return null;

			const key = discriminantKey(unwrap(target.argument));
			return key === null ? null : `typeof ${key}`;
		}
		case 'BinaryExpression': {
			if (target.left.type === 'PrivateIdentifier' || !isNumericSelector(target.operator)) {
				return null;
			}

			const left = referenceKey(unwrap(target.left));
			const right = operandKey(target.right);
			return left === null || right === null ? null : `(${left}${target.operator}${right})`;
		}
		case 'MemberExpression': {
			const key = referenceKey(target);
			if (key !== null || !target.computed || target.object.type === 'Super') return key;

			const object = referenceKey(unwrap(target.object));
			const index = referenceKey(unwrap(target.property));
			return object === null || index === null ? null : `${object}[${index}]`;
		}
		default:
			return referenceKey(target);
	}
}

function isNumericSelector(operator: ESTree.BinaryOperator) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Limit compound selectors to masks and remainders.
	switch (operator) {
		case '&':
		case '%':
			return true;
		default:
			return false;
	}
}

/**
 * A structural key for a comparison operand: a reference, `undefined`, or the type and value of a literal, a template
 * literal without expressions, or a negated number. Returns `null` for anything else.
 */
export function operandKey(node: ESTree.Expression) {
	const target = unwrap(node);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only references and literals have a structural key, so `default` covers the rest.
	switch (target.type) {
		case 'Literal':
			return 'regex' in target ? null : `${typeof target.value}:${String(target.value)}`;
		case 'TemplateLiteral': {
			const quasi = onlyElement(target.quasis);
			const cooked = quasi?.value.cooked;
			return typeof cooked === 'string' ? `string:${cooked}` : null;
		}
		case 'UnaryExpression': {
			const value = negatedNumber(target);
			return value === null ? null : `number:${String(value)}`;
		}
		case 'Identifier':
			return target.name;
		default:
			return referenceKey(target);
	}
}

/**
 * A structural key for a discriminant candidate: an identifier, `this`, or a member chain with static property names
 * (such as `node.type` or `this.kind`). Two expressions read the same reference when their keys are equal, regardless of
 * whitespace, parentheses, or optional chaining. Returns `null` for anything else (calls, literals, `undefined`, ...).
 * Expects a node without wrappers (see `unwrap`).
 */
export function referenceKey(target: ESTree.Expression): string | null {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only identifiers, `this`, and member chains are references, so `default` covers the rest.
	switch (target.type) {
		case 'Identifier':
			return target.name === 'undefined' ? null : target.name;
		case 'ThisExpression':
			return 'this';
		case 'MemberExpression': {
			const name = memberKey(target);
			if (name === null) return null;

			const object =
				target.object.type === 'Super' ? 'super' : referenceKey(unwrap(target.object));
			return object === null ? null : `${object}[${name}]`;
		}
		default:
			return null;
	}
}

/** The static key of the property that a member expression reads (see `staticKey`). */
export function memberKey({ property, computed }: ESTree.MemberExpression) {
	return staticKey(property.type === 'PrivateIdentifier' ? property : unwrap(property), computed);
}

/**
 * A key that differs for every property name: `#name` for a private name, and a length-prefixed `propertyName`
 * otherwise. Returns `null` when the property is computed from a non-literal key.
 */
export function staticKey(property: ESTree.PropertyKey, computed: boolean) {
	if (property.type === 'PrivateIdentifier') return `#${property.name}`;

	const name = propertyName(property, computed);
	return name === null ? null : `${name.length}:${name}`;
}

/** Strips wrappers that do not change which value an expression reads: optional chains and TypeScript assertions. */
export function unwrap(node: ESTree.Expression) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only a few of the several hundred node types matter, so `default` covers the rest.
	switch (node.type) {
		case 'ChainExpression':
		case 'TSNonNullExpression':
		case 'TSAsExpression':
		case 'TSSatisfiesExpression':
		case 'TSTypeAssertion':
			return unwrap(node.expression);
		default:
			return node;
	}
}
