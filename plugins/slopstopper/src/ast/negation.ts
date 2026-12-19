import type { ESTree, SourceCode } from '@oxlint/plugins';

import { AssertionError, assertNotNull } from '#assert.ts';
import { BindingIndex } from '#ast/bindings.ts';
import { caseComparandsOf } from '#ast/case-comparand.ts';
import { type CaseComparand, isCaseChain } from '#ast/discriminant.ts';
import { logicalOperands } from '#ast/logical-operands.ts';
import {
	flipEquality,
	flipRelational,
	isComparison,
	isEquality,
	isInequality,
} from '#ast/operators.ts';
import { type BinaryNode, type RelationalFlip, relationalFlipsOf } from '#ast/relational-flips.ts';

/** A text edit of the source: the range from `start` to `end` becomes `text`. */
interface Edit {
	start: number;
	end: number;
	text: string;
}

/**
 * What a negation consults in a file: the case comparands that keep a case chain whole (see `distributableGroup`), and
 * the form that negates each operand (see `NegatedFormOf`).
 */
export interface Negation {
	isCaseComparand: CaseComparand;
	formOf: NegatedFormOf;
}

/**
 * Picks how to negate an operand: `negatedForm`, which flips every relational comparison, or `provenForm`, which flips
 * only what the type checker proves.
 */
export type NegatedFormOf = (operand: ESTree.Expression) => NegatedForm;

/**
 * Builds the `Negation` of a file, which flips only the relational comparisons that the type checker proves free of
 * `NaN` (see `provenForm`). Call it once per file.
 */
export function negationOf(
	sourceCode: SourceCode,
	isCaseComparand = caseComparandsOf(new BindingIndex(sourceCode)),
) {
	return {
		isCaseComparand,
		formOf: provenFormsOf(sourceCode),
	} satisfies Negation;
}

/** Builds the `NegatedFormOf` of a file that picks `provenForm`. Call it once per file. */
export function provenFormsOf(sourceCode: SourceCode) {
	const flips = relationalFlipsOf(sourceCode);
	return (operand: ESTree.Expression) => provenForm(flips, operand);
}

/**
 * The form of `negatedForm`, except that a relational comparison that `flips` does not prove gets a prefixed `!`
 * instead of its flipped operator.
 */
function provenForm(flips: RelationalFlip, operand: ESTree.Expression) {
	const form = negatedForm(operand);
	return form.kind !== 'flip' || isEquality(form.operand.operator) || flips(form.operand)
		? form
		: ({
				kind: 'prefix',
				cancelled: form.cancelled,
				operand: form.operand,
			} satisfies PrefixedForm);
}

/**
 * The negated form of an operand: cancel each `!!` pair, then drop a remaining `!`, flip an equality or relational
 * operator, or prefix `!`. These cases live here alone, so that `negate` and the counts of `staysNegated` and
 * `operandWrappers` cannot disagree. The relational flip changes the result when an operand is `NaN`, so a fix uses
 * `provenForm` instead.
 */
export function negatedForm(operand: ESTree.Expression): NegatedForm {
	const cancelled: number[] = [];
	let rest = operand;
	while (
		rest.type === 'UnaryExpression' &&
		rest.operator === '!' &&
		rest.argument.type === 'UnaryExpression' &&
		rest.argument.operator === '!'
	) {
		cancelled.push(rest.range[0], rest.argument.range[0]);
		rest = rest.argument.argument;
	}

	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Every other expression takes a prefixed `!`, so `default` covers the rest.
	switch (rest.type) {
		case 'UnaryExpression':
			if (rest.operator === '!') return { kind: 'drop', cancelled, operand: rest };
			break;
		case 'BinaryExpression': {
			const operator = flipEquality(rest.operator) ?? flipRelational(rest.operator);
			if (operator !== null) return { kind: 'flip', cancelled, operand: rest, operator };
			break;
		}
		default:
			break;
	}
	return { kind: 'prefix', cancelled, operand: rest };
}

/**
 * Whether an expression is the whole test whose branches `no-negated-condition` swaps to remove a leading `!`: the test
 * of a ternary, or of an `if` whose `else` is no `else if`.
 */
export function isSwappableTest(node: ESTree.Expression) {
	const { parent } = node;
	// An expression whose parent is an `if` is its test.
	return parent.type === 'ConditionalExpression'
		? parent.test === node
		: parent.type === 'IfStatement' &&
				parent.alternate !== null &&
				parent.alternate.type !== 'IfStatement';
}

/**
 * Whether only the truthiness of an expression is read: it is the test of an `if`, a loop, or a ternary, or the operand
 * of `!`, directly or through the `&&` and `||` chains that hold it.
 */
export function readsTruthiness(node: ESTree.Expression) {
	let child: ESTree.Node = node;
	let { parent } = node;
	while (parent.type === 'LogicalExpression' && parent.operator !== '??') {
		child = parent;
		({ parent } = parent);
	}

	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only conditions and `!` read truthiness alone, so `default` covers the rest.
	switch (parent.type) {
		case 'IfStatement':
		case 'WhileStatement':
		case 'DoWhileStatement':
			// An expression whose parent is one of these statements is its test.
			return true;
		case 'ForStatement':
		case 'ConditionalExpression':
			return parent.test === child;
		case 'UnaryExpression':
			return parent.operator === '!';
		default:
			return false;
	}
}

/**
 * The text of a condition's negation for an `if` test, which reads only its truthiness. A chain that
 * `distributableGroup` accepts gets the negation distributed over its operands, nested chains included (see
 * `distributedText`), as `no-negated-group` asks. So `a && b` becomes `!a || !b`, and `(a && b) || c` becomes
 * `(!a || !b) && !c`. Any other test gets the edit of `negate`. So `!x` becomes `x`, `a === b` becomes `a !== b`,
 * `k === 1 || k === 2` becomes `!(k === 1 || k === 2)`, and `a > b && c > d` becomes `!(a > b && c > d)` unless both
 * comparisons flip. When the edit puts the `!` before the test's own grouping parentheses, the text spans them, as in
 * `!(a + b)` for `(a + b)`.
 */
export function negatedText(sourceCode: SourceCode, negation: Negation, test: ESTree.Expression) {
	const group = distributableGroup(negation, test);
	if (group !== null) return distributedText(sourceCode, negation, group);

	const { text } = sourceCode;
	const { start, end, text: replacement } = negate(sourceCode, negation.formOf, true, test);
	const [testStart, testEnd] = test.range;
	if (start >= testStart) {
		return text.slice(testStart, start) + replacement + text.slice(end, testEnd);
	}

	const {
		range: [, closingEnd],
	} = assertNotNull(sourceCode.getTokenAfter(test));
	return replacement + text.slice(end, closingEnd);
}

/**
 * The text of a chain in an `if` test with its negation distributed over every operand. A nested chain that
 * `distributableGroup` accepts is distributed too, inside its own parentheses or new ones. Any other operand gets the
 * edit of `negate`, which puts its `!` before the operand's own parentheses.
 */
function distributedText(
	sourceCode: SourceCode,
	negation: Negation,
	chain: ESTree.LogicalExpression,
): string {
	return distributeNegation(sourceCode, chain, operand => {
		const group = distributableGroup(negation, operand);
		if (group === null) return negate(sourceCode, negation.formOf, true, operand);

		const [start, end] = group.range;
		const text = distributedText(sourceCode, negation, group);
		const grouped = openingParenthesis(sourceCode, operand) !== null;
		return { start, end, text: grouped ? text : `(${text})` } satisfies Edit;
	});
}

/**
 * The text of a logical chain with `&&` and `||` swapped and every operand negated by `negateOperand`, which De Morgan's
 * law equates with the negated chain. Edits the source in place, so that comments, grouping parentheses, and line
 * breaks survive, and keeps the operand order, so that the result evaluates the same operands and short-circuits at the
 * same point. Callers pass the edit of `negate`, or one that also distributes over a nested chain (see `distributedText`).
 */
export function distributeNegation(
	sourceCode: SourceCode,
	chain: ESTree.LogicalExpression,
	negateOperand: (operand: ESTree.Expression) => Edit,
) {
	const { text } = sourceCode;
	const joiner = chain.operator === '&&' ? '||' : '&&';
	let output = '';
	let [cursor] = chain.range;
	let previous: ESTree.Expression | null = null;
	for (const operand of logicalOperands(chain, chain.operator)) {
		if (previous !== null) {
			const token = sourceCode.getFirstTokenBetween(
				previous,
				operand,
				candidate => candidate.value === chain.operator,
			);
			if (token === null) {
				throw new AssertionError('the operator token separates two operands');
			}
			output += text.slice(cursor, token.range[0]) + joiner;
			[, cursor] = token.range;
		}

		const { start, text: replacement, end } = negateOperand(operand);
		output += text.slice(cursor, start) + replacement;
		cursor = end;
		previous = operand;
	}

	return output + text.slice(cursor, chain.range[1]);
}

/**
 * The chain that `no-negated-group` asks to distribute a `!` over, or `null` for any other expression. That is a chain
 * that `deMorganChain` accepts, whose distribution leaves at most one `!(condition)` behind (see `distributedWrappers`). One
 * `!(condition)` around the chain reads better than several around its operands, as in `!(a > b) || !(c in d)`.
 */
export function distributableGroup(negation: Negation, node: ESTree.Expression) {
	const chain = deMorganChain(negation.isCaseComparand, node);
	return chain !== null && distributedWrappers(negation, chain) <= 1 ? chain : null;
}

/**
 * The number of `!(condition)` that distributing a `!` over a chain leaves around its operands: one per operand that gets a
 * prefixed `!` and binds looser than `!` (see `negatedForm`). A nested chain leaves what its own distribution leaves,
 * or one when it stays a negated group (see `distributableGroup`).
 */
export function distributedWrappers(negation: Negation, chain: ESTree.LogicalExpression) {
	let wrappers = 0;
	for (const operand of logicalOperands(chain, chain.operator)) {
		wrappers += operandWrappers(negation, operand);
	}
	return wrappers;
}

/** The number of `!(condition)` that `negate` or a nested distribution leaves around one operand (see `distributedWrappers`). */
function operandWrappers(negation: Negation, operand: ESTree.Expression): number {
	const form = negation.formOf(operand);
	if (form.kind !== 'prefix') return 0;

	const chain = deMorganChain(negation.isCaseComparand, form.operand);
	if (chain !== null) return Math.min(distributedWrappers(negation, chain), 1);
	return bindsLooserThanNot(form.operand.type) ? 1 : 0;
}

/**
 * An `&&` or `||` chain that De Morgan's law can distribute a `!` over, or `null` for any other expression. An `||`
 * chain that compares one discriminant with `===` against case comparands (see `isCaseChain`) does not count.
 * `prefer-switch-lookup` turns that chain into a `switch`. A distributed `!==` chain would draw `prefer-de-morgan`
 * instead.
 */
export function deMorganChain(isCaseComparand: CaseComparand, node: ESTree.Expression) {
	if (node.type !== 'LogicalExpression') return null;
	switch (node.operator) {
		case '&&':
			return node;
		case '||':
			return isCaseChain(isCaseComparand, '===', logicalOperands(node, '||')) ? null : node;
		case '??':
			return null;
	}
}

/**
 * The edit that negates one operand in the form that `formOf` picks. Each `!!` pair before the edited operand goes
 * away. So `!!(a === b)` becomes `a !== b` rather than `!(a === b)`. Where `truthiness` fails, the result still produces
 * a `boolean`.
 */
export function negate(
	sourceCode: SourceCode,
	formOf: NegatedFormOf,
	truthiness: boolean,
	operand: ESTree.Expression,
) {
	const form = formOf(operand);
	const edit = formEdit(sourceCode, truthiness, form);
	if (form.cancelled.length === 0) return edit;

	const { text } = sourceCode;
	const [start] = operand.range;
	let kept = '';
	let cursor = start;
	for (const bang of form.cancelled) {
		kept += text.slice(cursor, bang);
		cursor = bang + 1;
	}
	return {
		start,
		end: edit.end,
		text: kept + text.slice(cursor, edit.start) + edit.text,
	} satisfies Edit;
}

/**
 * The edit of one negated form: drop the `!` of `!x` (or double it unless `truthiness` holds or `x` is a comparison,
 * which is already a `boolean`), write the flipped operator, or prefix `!`. A prefixed `!` goes before the operand's own
 * parentheses, or adds parentheses when the operand binds looser than `!`.
 */
function formEdit(sourceCode: SourceCode, truthiness: boolean, form: NegatedForm) {
	const [start, end] = form.operand.range;

	switch (form.kind) {
		case 'drop': {
			const { argument } = form.operand;
			const isBoolean =
				argument.type === 'BinaryExpression' && isComparison(argument.operator);
			return truthiness || isBoolean
				? { start, end: start + 1, text: '' }
				: { start, end: start, text: '!' };
		}
		case 'flip': {
			const { left, right, operator } = form.operand;
			const token = sourceCode.getFirstTokenBetween(
				left,
				right,
				candidate => candidate.value === operator,
			);
			if (token === null) {
				throw new AssertionError('the operator token separates two operands');
			}
			return { start: token.range[0], end: token.range[1], text: form.operator };
		}
		case 'prefix': {
			const opening = openingParenthesis(sourceCode, form.operand);
			if (opening !== null) {
				const [position] = opening.range;
				return { start: position, end: position, text: '!' };
			}
			return bindsLooserThanNot(form.operand.type)
				? { start, end, text: `!(${sourceCode.getText(form.operand)})` }
				: { start, end: start, text: '!' };
		}
	}
}

/**
 * The opening parenthesis of the grouping parentheses that directly enclose a node, or `null` when none do. The
 * parentheses of an `if`, `while`, `do`, or `switch` around its test belong to the statement. So such a test counts
 * as grouped only inside a second pair, as in `if ((x = read()))`.
 */
export function openingParenthesis(sourceCode: SourceCode, node: ESTree.Node) {
	const opening = sourceCode.getTokenBefore(node);
	const closing = sourceCode.getTokenAfter(node);
	if (opening?.value !== '(' || closing?.value !== ')') return null;
	if (!isStatementTest(node)) return opening;

	const outer = sourceCode.getTokenBefore(opening);
	const after = sourceCode.getTokenAfter(closing);
	return outer?.value === '(' && after?.value === ')' ? opening : null;
}

/** Whether a node is the parenthesized test of an `if`, `while`, `do`, or `switch` statement. */
function isStatementTest(node: ESTree.Node) {
	const { parent } = node;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these statements put their own parentheses around a test, so `default` covers the rest.
	switch (parent?.type) {
		case 'IfStatement':
		case 'WhileStatement':
		case 'DoWhileStatement':
			return parent.test === node;
		case 'SwitchStatement':
			return parent.discriminant === node;
		default:
			return false;
	}
}

/**
 * Whether an expression without grouping parentheses needs them after a prefixed `!`: every expression that binds looser
 * than `!`. A whole `if` test can be any of them, as in `if (x = read())`.
 */
function bindsLooserThanNot(type: ESTree.Expression['type']) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Every other expression binds at least as tightly as `!`.
	switch (type) {
		case 'BinaryExpression':
		case 'LogicalExpression':
		case 'ConditionalExpression':
		case 'AssignmentExpression':
		case 'SequenceExpression':
		case 'ArrowFunctionExpression':
		case 'YieldExpression':
		case 'TSAsExpression':
		case 'TSSatisfiesExpression':
			return true;
		default:
			return false;
	}
}

/**
 * How `negate` rewrites an operand once every `!!` pair in front of it cancels: `cancelled` holds the positions of those
 * `!`, and `operand` is what remains.
 */
interface FormBase {
	cancelled: number[];
	operand: ESTree.Expression;
}

/** A form that removes the `!` of `!x`. */
interface DroppedForm extends FormBase {
	kind: 'drop';
	operand: ESTree.UnaryExpression;
}

/** A form that writes `operator` in place of the comparison's own. */
interface FlippedForm extends FormBase {
	kind: 'flip';
	operand: BinaryNode;
	operator: ESTree.BinaryOperator;
}

/** A form that puts a `!` before the operand. */
interface PrefixedForm extends FormBase {
	kind: 'prefix';
}

/** The form that `negatedForm` or `provenForm` picks. */
export type NegatedForm = DroppedForm | FlippedForm | PrefixedForm;

/**
 * The negations that De Morgan's law leaves when it moves a chain's negation outside: the outer `!` plus one per operand
 * whose negation in the form that `formOf` picks still counts as one (see `staysNegated`). Each relational comparison
 * that `provenForm` does not flip adds one over `negatedForm`.
 */
export function negationsAfter(formOf: NegatedFormOf, operands: ESTree.Expression[]) {
	let after = 1;
	for (const operand of operands) if (staysNegated(formOf(operand))) ++after;
	return after;
}

/**
 * Whether the negation that `negate` gives an operand in a truthiness position still counts as a negation (see
 * `isNegated`). So `!!x` gives `!x`, `!(a !== b)` gives `a !== b`, and `a > b` gives `!(a > b)` unless it flips, which
 * do, but `!x` and `a !== b` give `x` and `a === b`, which do not.
 */
function staysNegated(form: NegatedForm) {
	switch (form.kind) {
		case 'drop':
			return isNegated(form.operand.argument);
		case 'flip':
			return isInequality(form.operator);
		case 'prefix':
			return true;
	}
}

/** Whether an operand counts as a negation: `!x`, `a !== b`, or `a != b`. */
export function isNegated(operand: ESTree.Expression) {
	return operand.type === 'UnaryExpression'
		? operand.operator === '!'
		: operand.type === 'BinaryExpression' && isInequality(operand.operator);
}
