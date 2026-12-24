import type { ESTree, SourceCode, Variable, Visitor } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { assertDefined } from '#assert.ts';
import { BindingIndex, constInitializer, unwrittenDefinition } from '#ast/bindings.ts';
import { caseComparandsOf } from '#ast/case-comparand.ts';
import { type CaseTest, CaseTests } from '#ast/case-test.ts';
import {
	type CaseComparand,
	operandKey,
	caseSide,
	referenceKey,
	unwrap,
} from '#ast/discriminant.ts';
import { leadingOperand, logicalOperands } from '#ast/logical-operands.ts';
import { flipEquality, isEquality, isInequality } from '#ast/operators.ts';

/** The statements of a program, block, static block, namespace, or `switch` case. */
type StatementList = readonly (ESTree.Directive | ESTree.Statement)[];

/**
 * A decision that reads better as a `switch`: `if` statements that compare one discriminant against two or more
 * distinct case values with `===`, as the whole test or as the leading operand of an `&&` chain, owned by
 * `prefer-switch`. The decision covers the statements from `firstIndex` to `lastIndex` of its list; `branches` holds
 * its cases in source order, and `ending` says what becomes `default`.
 */
export interface SwitchDecision {
	kind: 'switch';
	head: ESTree.IfStatement;
	members: ESTree.IfStatement[];
	discriminant: ESTree.Expression;
	branches: SwitchBranch[];
	hasIndependentBranches: boolean;
	hasMembership: boolean;
	hasGuard: boolean;
	ending: SwitchEnding;
	statements: StatementList;
	firstIndex: number;
	lastIndex: number;
}

/**
 * A case member of a switch decision and the comparands of its test, one per `||` alternative, in source order. A test
 * `x === A && <rest>` names one case, and its `&&` chain is the `condition` that the case body still checks.
 */
export interface SwitchBranch {
	member: ESTree.IfStatement;
	comparands: ESTree.Expression[];
	condition: ESTree.LogicalExpression | null;
}

/**
 * What follows the last case of a switch decision: nothing (`open`), the `alternate` of the last case (`else`), a
 * trailing `guard` whose test names one more case `comparand`, or the `complement` of the last case.
 */
type SwitchEnding = OpenEnding | ElseEnding | GuardEnding | ComplementEnding;

/** A switch decision that ends without a `default`. */
interface OpenEnding {
	kind: 'open';
}

/** A switch decision whose final `else` becomes the `default`. */
interface ElseEnding {
	kind: 'else';
	alternate: ESTree.Statement;
}

/** A switch decision whose trailing guard names one more case and whose exit becomes the `default`. */
interface GuardEnding {
	kind: 'guard';
	guard: ESTree.IfStatement;
	comparand: ESTree.Expression;
}

/** A switch decision whose complement of the last case becomes the `default`. */
interface ComplementEnding {
	kind: 'complement';
	complement: ESTree.IfStatement;
}

/**
 * Two adjacent `if` statements without `else` whose tests split on one condition: one test holds `condition`, the
 * other holds `negation`. Owned by `merge-exclusive-branches`.
 */
export interface SplitDecision {
	kind: 'split';
	first: ESTree.IfStatement;
	second: ESTree.IfStatement;
	condition: ESTree.Expression;
	negation: ESTree.Expression;
}

type Decision = SwitchDecision | SplitDecision;

/** A statement list under split, with the rule's case comparands and the receiver of its decisions. */
interface ListWalk {
	statements: StatementList;
	index: DecisionIndex;
	onDecision: (decision: Decision) => void;
}

/** Where an equality decision starts: a link of an `if`-`else` chain, its statement's index, and whether every earlier link of the chain always exits. */
interface ChainStart {
	link: ESTree.IfStatement;
	index: number;
	exits: boolean;
}

/** The cases of an equality decision so far. Unknown case values count as distinct. */
interface Cases {
	index: DecisionIndex;
	key: string | null;
	discriminant: ESTree.Expression | null;
	values: Set<string>;
	count: number;
	lastValue: string | null;
	branches: SwitchBranch[];
	hasMembership: boolean;
	hasGuard: boolean;
	ending: SwitchEnding | null;
}

export class DecisionIndex {
	#dynamic = false;
	readonly bindings: BindingIndex;
	readonly #parser: CaseTests;
	readonly #stable = new Map<Variable, boolean>();
	readonly isCaseComparand: CaseComparand;
	readonly switches: SwitchDecision[] = [];
	readonly splits: SplitDecision[] = [];
	readonly #lists = new WeakSet<ESTree.Node>();
	readonly #tests = new WeakMap<ESTree.Expression, CaseTest | null>();
	readonly #conditionals = new WeakMap<ESTree.ConditionalExpression, ESTree.Expression | null>();
	readonly #splitMembers = new WeakSet<ESTree.IfStatement>();
	readonly #owned = new WeakSet<ESTree.IfStatement>();

	constructor(sourceCode: SourceCode) {
		this.bindings = new BindingIndex(sourceCode);
		this.isCaseComparand = caseComparandsOf(this.bindings);
		this.#parser = new CaseTests(this.bindings, this.isCaseComparand);
	}

	/** Each reporter can start traversal independently. #inList parses each statement list once. */
	visitor() {
		return {
			CallExpression: ({ callee }) => {
				if (this.#dynamic || callee.type === 'Super') return;

				const target = unwrap(callee);
				if (target.type === 'Identifier' && target.name === 'eval') this.#dynamic = true;
			},
			WithStatement: () => {
				this.#dynamic = true;
			},
			...statementListVisitor(statements => this.#inList(statements)),
			IfStatement: node => {
				const { parent } = node;
				if (
					(parent.type === 'IfStatement' && parent.alternate === node) ||
					holdsStatements(parent)
				) {
					return;
				}
				this.#inList([node]);
			},
		} satisfies Visitor;
	}

	/** A parsed selector or split condition can be read once only if the skipped evaluations have no effects.
	 * Members can invoke getters, loose equality can coerce objects, and sloppy parameters can alias arguments.
	 */
	isStable(expression: ESTree.Expression) {
		return !this.#dynamic && this.#stableRead(unwrap(expression));
	}

	#stableRead(node: ESTree.Expression): boolean {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Everything outside these parsed forms may have observable reads.
		switch (node.type) {
			case 'ThisExpression':
			case 'Literal':
				return true;
			case 'UnaryExpression':
				return this.#stableRead(unwrap(node.argument));
			case 'BinaryExpression':
				return this.#stableComparison(node);
			case 'Identifier': {
				if (node.name === 'undefined' && this.bindings.sourceCode.isGlobalReference(node)) {
					return true;
				}

				const variable = this.bindings.resolve(node);
				if (variable === null) return false;

				const known = this.#stable.get(variable);
				if (typeof known !== 'undefined') return known;

				const definition = unwrittenDefinition(variable);
				let stable = false;
				if (definition !== null) {
					stable =
						variable.scope.type === 'global'
							? constInitializer(definition) !== null
							: variable.scope.isStrict || definition.type !== 'Parameter';
				}
				this.#stable.set(variable, stable);
				return stable;
			}
			default:
				return false;
		}
	}

	#stableComparison(node: ESTree.BinaryExpression | ESTree.PrivateInExpression) {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only strict comparisons avoid coercion.
		switch (node.operator) {
			case '===':
			case '!==':
				return this.#stableRead(unwrap(node.left)) && this.#stableRead(unwrap(node.right));
			default:
				return false;
		}
	}

	/** Whether a switch or complementary split already groups this test. */
	claimsTest(member: ESTree.IfStatement) {
		return this.owns(member) || this.#splitMembers.has(member);
	}

	owns(member: ESTree.IfStatement) {
		if (this.#owned.has(member)) return true;

		let head = member;
		while (true) {
			const block = head.parent;
			const branch =
				block.type === 'BlockStatement' && block.body.length === 1 ? block : head;
			if (branch.parent.type !== 'IfStatement' || branch.parent.alternate !== branch) break;
			head = branch.parent;
		}

		const { parent } = head;
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Unbraced bodies form singleton lists.
		switch (parent.type) {
			case 'Program':
			case 'BlockStatement':
			case 'StaticBlock':
			case 'TSModuleBlock':
				this.#inList(parent.body);
				break;
			case 'SwitchCase':
				this.#inList(parent.consequent);
				break;
			default:
				this.#inList([head]);
		}
		if (
			head !== member &&
			!this.#owned.has(member) &&
			member.parent.type === 'BlockStatement'
		) {
			this.#inList(member.parent.body);
		}
		return this.#owned.has(member);
	}

	#inList(statements: StatementList) {
		// oxlint-disable-next-line slopstopper/require-array-rest -- The first node identifies the list. splitDecisions consumes the whole list.
		const [first] = statements; // eslint-disable-line slopstopper/require-array-rest
		if (typeof first === 'undefined' || this.#lists.has(first)) return;
		this.#lists.add(first);
		if (first.type === 'IfStatement' && this.#owned.has(first)) return;

		splitDecisions({
			statements,
			index: this,
			onDecision: decision => {
				if (decision.kind === 'split') {
					this.splits.push(decision);
					this.#splitMembers.add(decision.first);
					this.#splitMembers.add(decision.second);
					return;
				}
				this.switches.push(decision);
				for (const member of decision.members) this.#owned.add(member);
			},
		});
	}

	conditional(node: ESTree.ConditionalExpression) {
		const known = this.#conditionals.get(node);
		if (typeof known !== 'undefined') return known;

		const result = this.#conditional(node);
		this.#conditionals.set(node, result);
		return result;
	}

	#conditional({ test, alternate }: ESTree.ConditionalExpression) {
		if (alternate.type !== 'ConditionalExpression') return null;

		const first = this.test(test);
		if (first === null) return null;

		const next = this.test(alternate.test);
		if (next?.key !== first.key) return null;
		for (const value of next.values) {
			if (first.values.has(value)) return null;
		}
		return first.discriminant;
	}

	test(expression: ESTree.Expression) {
		const known = this.#tests.get(expression);
		if (typeof known !== 'undefined') return known;

		const parsed = this.#parser.parse(expression);
		this.#tests.set(expression, parsed);
		return parsed;
	}
}

/* eslint-disable slopstopper/prefer-class-over-factory -- The handlers must be enumerable for object spread. */
/** Visit every statement list, including module bodies and individual switch cases. */
// oxlint-disable-next-line slopstopper/prefer-class-over-factory -- Both rules spread these handlers into a visitor, which requires own enumerable properties.
export function statementListVisitor(visit: (statements: StatementList) => void) {
	return {
		Program: ({ body }) => visit(body),
		BlockStatement: ({ body }) => visit(body),
		StaticBlock: ({ body }) => visit(body),
		SwitchCase: ({ consequent }) => visit(consequent),
		TSModuleBlock: ({ body }) => visit(body),
	} satisfies Visitor;
}

/* eslint-enable slopstopper/prefer-class-over-factory */

/** Whether a node holds a statement list (see `StatementList`). */
export function holdsStatements(node: ESTree.Node) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only the five statement-list holders matter, so `default` covers the rest.
	switch (node.type) {
		case 'Program':
		case 'BlockStatement':
		case 'StaticBlock':
		case 'TSModuleBlock':
		case 'SwitchCase':
			return true;
		default:
			return false;
	}
}

/**
 * Splits a statement list into decisions, scanning it once in source order. Each `if` statement and each link of its
 * `else if` chain may start an equality decision; an `if` without `else` that starts none may pair with the next one
 * into a boolean split. A statement that a decision claims starts no other decision, so the decisions are disjoint.
 */
function splitDecisions(walk: ListWalk) {
	let index = 0;
	while (index < walk.statements.length) index = splitAt(walk, index);
}

/** Splits the decisions that start in the statement at `index`, and returns the index of the next statement to split. */
function splitAt(walk: ListWalk, index: number) {
	const { statements, onDecision } = walk;
	const statement = assertDefined(statements[index]);
	if (statement.type !== 'IfStatement') return index + 1;

	let link: ESTree.Statement | null = statement;
	let at = index;
	let exits = true;
	while (link?.type === 'IfStatement') {
		const found = switchAt(walk, { link, index: at, exits });
		if (found !== null) {
			const { decision, last } = found;
			onDecision(decision);
			at = decision.lastIndex;
			({ exits } = found);
			link = last.alternate;
			continue;
		}

		const next = statements[at + 1];
		if (
			link === statements[at] &&
			link.alternate === null &&
			next?.type === 'IfStatement' &&
			next.alternate === null
		) {
			const split = findSplit(link, next);
			if (split !== null) {
				onDecision(split);
				return at + 2;
			}
		}

		exits &&= alwaysExits(link.consequent);
		link = link.alternate;
	}
	return at + 1;
}

/**
 * The equality decision that starts at a chain link, or `null` when it compares fewer than two distinct case values.
 * A member continues through its `else if`. It can continue through the next `if` statement when every branch so far
 * exits or the cases name distinct comparands and the next statement has no `else`.
 * After the last case, the complement `x !== A` of that case, or a trailing guard (see `addDefault`), becomes `default`.
 * Also returns the last member and whether every member always exits.
 */
function switchAt(
	{ statements, index: decisions }: ListWalk,
	{ link: head, index: firstIndex, exits: headExits }: ChainStart,
) {
	const cases: Cases = {
		index: decisions,
		key: null,
		discriminant: null,
		values: new Set<string>(),
		count: 0,
		lastValue: null,
		branches: [],
		hasMembership: false,
		hasGuard: false,
		ending: null,
	};

	const members: ESTree.IfStatement[] = [];
	let link = head;
	let index = firstIndex;
	let exits = headExits;
	let lastIndex = index;
	let isSibling = false;
	let hasIndependentBranches = false;
	while (true) {
		const needsExclusiveCases = isSibling && !exits;

		if (!addCases(cases, link)) {
			if (isSibling && exits && addDefault(cases, link, exits)) {
				members.push(link);
				lastIndex = index;
			}
			break;
		}

		members.push(link);
		lastIndex = index;
		hasIndependentBranches ||= needsExclusiveCases;

		const exitsBefore = exits;
		exits &&= alwaysExits(link.consequent);

		const { alternate } = link;
		const nested =
			alternate?.type === 'BlockStatement' ? onlyElement(alternate.body) : alternate;
		if (nested?.type === 'IfStatement') {
			link = nested;
			isSibling = false;
			continue;
		}

		const next = statements[index + 1];
		if (alternate !== null || next?.type !== 'IfStatement') break;
		if (!exits) {
			if (exitsBefore && addDefault(cases, next, exits)) {
				members.push(next);
				lastIndex = index + 1;
				break;
			}
			if (head !== statements[firstIndex] || next.alternate !== null) break;
		}

		++index;
		link = next;
		isSibling = true;
	}

	if (cases.discriminant === null || cases.count < 2 || members.length < 2) return null;

	const last = assertDefined(members.at(-1));
	let { ending } = cases;
	if (ending === null) {
		const { alternate } = last;
		ending = alternate === null ? { kind: 'open' } : { kind: 'else', alternate };
	}

	const decision = {
		kind: 'switch',
		head,
		members,
		discriminant: cases.discriminant,
		branches: cases.branches,
		hasIndependentBranches,
		hasMembership: cases.hasMembership,
		hasGuard: cases.hasGuard,
		ending,
		statements,
		firstIndex,
		lastIndex,
	} satisfies SwitchDecision;
	return { decision, last, exits };
}

/**
 * Adds the cases of a member's test to the decision when every `||` alternative compares the decision's discriminant
 * with `===` against a case comparand, or when the test is an `&&` chain whose leading operand is such a comparison.
 * A repeated label could swallow a later branch when a case condition fails.
 * Returns `false`, adding nothing, when any alternative does not fit.
 *
 * A failed `<rest>` of `x === A && <rest>` leaves the decision like a `break` from `case A` does: no later test of the
 * decision can hold for the same value, so only a final `else` or a `default` would still run.
 */
function addCases(cases: Cases, member: ESTree.IfStatement) {
	const test = cases.index.test(member.test);
	if (test === null || (cases.key !== null && cases.key !== test.key)) return false;
	for (const value of test.values) {
		if (cases.values.has(value)) return false;
	}

	cases.key = test.key;
	cases.discriminant ??= test.discriminant;
	cases.hasMembership ||= test.membership;
	cases.hasGuard ||= test.condition !== null;
	cases.count += test.comparands.length;
	for (const value of test.values) cases.values.add(value);
	cases.lastValue = test.singleValue;
	cases.branches.push({ member, comparands: test.comparands, condition: test.condition });
	return true;
}

/**
 * Adds a branch that becomes `default` after the last case: the complement `x !== A` of that case, or, when every
 * branch so far exits, a trailing guard `if (x !== A) <exit>` or `if (x !== A || <rest>) <exit>` that adds case `A`,
 * whose body is the code after the guard. Returns whether the statement is such a branch. No case may hold a
 * `condition`, because the `default` must also run when that condition fails.
 */
function addDefault(cases: Cases, statement: ESTree.IfStatement, exits: boolean) {
	if (statement.alternate !== null || cases.hasGuard) {
		return false;
	}

	const { test } = statement;
	const complement = caseSide(cases.index.isCaseComparand, '!==', test);
	if (
		complement?.key === cases.key &&
		cases.lastValue !== null &&
		operandKey(complement.comparand) === cases.lastValue
	) {
		cases.ending = { kind: 'complement', complement: statement };
		return true;
	}

	if (!exits || !alwaysExits(statement.consequent)) return false;

	const guard = leadingOperand(test, '||');
	const side = guard === test ? complement : caseSide(cases.index.isCaseComparand, '!==', guard);
	if (side === null || side.key !== cases.key) return false;

	const value = operandKey(side.comparand);
	if (value !== null && cases.values.has(value)) return false;
	++cases.count;
	if (value !== null) cases.values.add(value);
	cases.ending = { kind: 'guard', guard: statement, comparand: side.comparand };
	return true;
}

/**
 * The boolean split between two `if` statements: the first operand pair of their tests where one operand negates the
 * other, keeping the positive one as the condition. An operand is the whole test or a top-level `&&` operand.
 */
function findSplit(first: ESTree.IfStatement, second: ESTree.IfStatement) {
	const secondOperands = logicalOperands(second.test, '&&');
	for (const left of logicalOperands(first.test, '&&')) {
		const leftTarget = unwrap(left);
		for (const right of secondOperands) {
			const rightTarget = unwrap(right);
			if (negates(rightTarget, leftTarget)) {
				return {
					kind: 'split',
					first,
					second,
					condition: left,
					negation: right,
				} satisfies SplitDecision;
			}
			if (negates(leftTarget, rightTarget)) {
				return {
					kind: 'split',
					first,
					second,
					condition: right,
					negation: left,
				} satisfies SplitDecision;
			}
		}
	}
	return null;
}

/**
 * Whether `negation` is `!condition`, or the inverse equality comparison (`!==` for `===`, `!=` for `==`) of the same
 * operands. Expects both nodes without wrappers (see `unwrap`).
 */
function negates(negation: ESTree.Expression, condition: ESTree.Expression) {
	if (negation.type === 'UnaryExpression') {
		const key = negation.operator === '!' ? conditionKey(unwrap(negation.argument)) : null;
		return key !== null && key === conditionKey(condition);
	}

	return (
		negation.type === 'BinaryExpression' &&
		condition.type === 'BinaryExpression' &&
		isInequality(negation.operator) &&
		flipEquality(negation.operator) === condition.operator &&
		negation.left.type !== 'PrivateIdentifier' &&
		sameOperand(negation.left, condition.left) &&
		sameOperand(negation.right, condition.right)
	);
}

/**
 * A structural key for a condition: a reference (see `referenceKey`), its `!` negation, or an equality comparison of
 * references and literals. Returns `null` for anything else, such as calls. Expects a node without wrappers (see
 * `unwrap`).
 */
function conditionKey(target: ESTree.Expression): string | null {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only negations and comparisons wrap other conditions, so `default` covers the rest.
	switch (target.type) {
		case 'UnaryExpression': {
			if (target.operator !== '!') return null;

			const key = conditionKey(unwrap(target.argument));
			return key === null ? null : `!${key}`;
		}
		case 'BinaryExpression': {
			if (target.left.type === 'PrivateIdentifier' || !isEquality(target.operator)) {
				return null;
			}

			const left = operandKey(target.left);
			const right = operandKey(target.right);
			return left === null || right === null ? null : `${left}${target.operator}${right}`;
		}
		default:
			return referenceKey(target);
	}
}

function sameOperand(left: ESTree.Expression, right: ESTree.Expression) {
	const key = operandKey(left);
	return key !== null && key === operandKey(right);
}

/**
 * Whether a statement always exits: a `return`, `throw`, `continue`, or `break`, alone or as the last statement of a
 * block. An unlabeled `break` counts too; `prefer-switch` skips decisions that hold one.
 */
export function alwaysExits(statement: ESTree.Directive | ESTree.Statement): boolean {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only exits and blocks matter, so `default` covers the rest.
	switch (statement.type) {
		case 'ReturnStatement':
		case 'ThrowStatement':
		case 'ContinueStatement':
		case 'BreakStatement':
			return true;
		case 'BlockStatement': {
			const last = statement.body.at(-1);
			return typeof last !== 'undefined' && alwaysExits(last);
		}
		default:
			return false;
	}
}

/** Only the case labels belong to the enclosing decision. Additional guards are independent. */
export function isSwitchTest(index: DecisionIndex, node: ESTree.Node) {
	let current = node;
	while (current.parent !== null) {
		const { parent } = current;
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Stop outside a test or its collection receiver.
		switch (parent.type) {
			case 'IfStatement':
				return parent.test === current && index.owns(parent);
			case 'ConditionalExpression': {
				if (parent.test !== current) return false;

				const outer = parent.parent;
				return (
					index.conditional(parent) !== null ||
					(outer.type === 'ConditionalExpression' &&
						outer.alternate === parent &&
						index.conditional(outer) !== null)
				);
			}
			case 'LogicalExpression':
				if (parent.operator === '&&' && parent.left !== current) return false;
				break;
			case 'CallExpression':
			case 'MemberExpression':
			case 'NewExpression':
			case 'TSAsExpression':
			case 'TSSatisfiesExpression':
			case 'TSNonNullExpression':
			case 'TSTypeAssertion':
			case 'ChainExpression':
				break;
			default:
				return false;
		}
		current = parent;
	}
	return false;
}
