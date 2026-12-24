import type { CreateRule, ESTree, SourceCode } from '@oxlint/plugins';

import { unwrittenDefinition } from '#ast/bindings.ts';
import {
	alwaysExits,
	DecisionIndex,
	holdsStatements,
	statementListVisitor,
} from '#ast/decisions.ts';
import { operandKey, referenceKey, unwrap } from '#ast/discriminant.ts';
import { absenceComparison } from '#ast/literals.ts';
import { leadingOperand } from '#ast/logical-operands.ts';
import { isEquality, isStrictEquality } from '#ast/operators.ts';
import { type TypeServices, typeAtLocation, typeServicesOf } from '#type-services.ts';

import { rewrite } from './rewrite.ts';

type Sentinel = 'null' | 'undefined' | 'both' | 'truthy';

interface Run {
	reported: boolean;
	regions: ESTree.Node[];
	sentinel: Sentinel;
	node: ESTree.Expression;
}

export const NO_REPEATED_CHECKS = {
	meta: {
		type: 'suggestion',
		hasSuggestions: true,
		docs: { description: 'Group adjacent work that checks the same condition.' },
		messages: {
			guarded:
				'An earlier guard already exits when this value is missing. Remove the repeated test.',
			group: 'Group these statements in one `if`.',
			repeated:
				'Check `{{condition}}` once. Group the work in one `if`. Keep separate reads if the value can change.',
			declarations:
				'Check `{{condition}}` once. Declare the values with `let` and assign them in one `if`.',
		},
		schema: [],
	},
	create(context, decisions = new DecisionIndex(context.sourceCode)) {
		const { sourceCode } = context;
		const tracker = new CheckTracker(sourceCode);
		const { CallExpression, WithStatement } = decisions.visitor();

		return {
			CallExpression,
			WithStatement,
			'Program:exit'() {
				for (const { run, node } of tracker.pending) {
					const change = rewrite(context, decisions, run.regions, run.node);
					context.report({
						node,
						messageId: run.regions.every(
							region => region.type === 'VariableDeclaration',
						)
							? 'declarations'
							: 'repeated',
						data: { condition: sourceCode.getText(run.node) },
						suggest:
							change === null
								? null
								: [
										{
											messageId: 'group',
											fix: fixer =>
												fixer.replaceTextRange(change.range, change.text),
										},
									],
					});
				}
			},
			...statementListVisitor(statements => {
				let previous: ESTree.Node | undefined;
				let guarded: Set<string> | undefined;
				for (const statement of statements) {
					if (typeof previous !== 'undefined') tracker.after(previous, statement);
					previous = statement;
					if (statement.type !== 'IfStatement' || statement.alternate !== null) continue;

					const { test } = statement;
					if (test.type !== 'BinaryExpression' || test.operator !== '===') continue;

					const check =
						absenceComparison(sourceCode, test.left, test.right) ??
						absenceComparison(sourceCode, test.right, test.left);
					if (check?.target.type !== 'Identifier') continue;

					const key = `${check.kind}:${check.target.name}`;
					if (guarded?.has(key) === true) {
						tracker.ignore(test);
						context.report({ node: test, messageId: 'guarded' });
					} else if (alwaysExits(statement.consequent)) {
						const variable = decisions.bindings.resolve(check.target);
						if (variable === null) continue;

						const definition = unwrittenDefinition(variable);
						// A hoisted var can still receive its initializer after this guard.
						if (definition === null || definition.name.range[0] > test.range[0]) {
							continue;
						}
						guarded ??= new Set<string>();
						guarded.add(key);
					}
				}
			}),
			IfStatement(node) {
				if (holdsStatements(node.parent) && decisions.claimsTest(node)) {
					tracker.ignore(node.test);
				} else {
					tracker.test(node);
				}
			},
			ConditionalExpression: node => tracker.test(node),
			ChainExpression(site) {
				visitChain(tracker, site, site.expression);
			},
			'UnaryExpression:exit'({ operator, argument }) {
				if (operator === 'delete') tracker.write(unwrap(argument));
			},
			LogicalExpression(node) {
				if (node.operator === '??' && node.left.type !== 'ChainExpression') {
					tracker.presence(node, node.left);
				}
			},
			'AssignmentExpression:exit': ({ left }) => tracker.write(left),
			'UpdateExpression:exit': ({ argument }) => tracker.write(argument),
		};
	},
} satisfies CreateRule;

interface Condition {
	node: ESTree.Expression;
	key: string;
	sentinel: Sentinel;
}

/** One traversal owns the statement order, writes and runs for a single file. */
class CheckTracker {
	readonly #sourceCode: SourceCode;
	readonly #services: TypeServices | null;
	readonly #runs = new WeakMap<ESTree.Node, Map<string, Run>>();
	readonly #previous = new WeakMap<ESTree.Node, ESTree.Node>();
	readonly #writes = new Map<string, number>();
	readonly #owned = new WeakSet<ESTree.Node>();
	readonly #reported = new WeakSet<ESTree.Node>();
	readonly pending: { run: Run; node: ESTree.Expression }[] = [];
	#revision = 0;

	constructor(sourceCode: SourceCode) {
		this.#sourceCode = sourceCode;
		this.#services = typeServicesOf(sourceCode);
	}

	after(previous: ESTree.Node, statement: ESTree.Node) {
		this.#previous.set(statement, previous);
	}

	ignore(test: ESTree.Expression) {
		this.#owned.add(test);
	}

	test(site: ESTree.IfStatement | ESTree.ConditionalExpression) {
		if (this.#owned.has(site.test)) return;

		const condition = conditionOf(this.#sourceCode, this.#writes, site.test);
		if (condition !== null) this.#record(site, condition);
	}

	presence(site: ESTree.Node, receiver: ESTree.Expression) {
		const condition = referenceCondition(this.#writes, receiver, 'both');
		if (condition !== null) this.#record(site, condition);
	}

	write(node: ESTree.Node) {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only direct writes have a static key.
		switch (node.type) {
			case 'Identifier':
				this.#writes.set(node.name, ++this.#revision);
				break;
			case 'MemberExpression': {
				const key = referenceKey(node);
				if (key !== null) this.#writes.set(key, ++this.#revision);
				break;
			}
			case 'ArrayPattern':
				for (const element of node.elements) if (element !== null) this.write(element);
				break;
			case 'ObjectPattern':
				for (const field of node.properties) {
					this.write(field.type === 'RestElement' ? field.argument : field.value);
				}
				break;
			case 'AssignmentPattern':
				this.write(node.left);
				break;
			case 'RestElement':
				this.write(node.argument);
				break;
			default:
				break;
		}
	}

	#record(site: ESTree.Node, { key, node, sentinel }: Condition) {
		const region = regionOf(site, this.#owned);
		if (region === null) return;

		let current = this.#runs.get(region);
		if (typeof current === 'undefined') {
			current = new Map<string, Run>();
			this.#runs.set(region, current);
		}

		let run = current.get(key);
		if (typeof run === 'undefined') {
			const prior = this.#previous.get(region);
			if (typeof prior !== 'undefined') run = this.#runs.get(prior)?.get(key);
		}
		if (typeof run === 'undefined' || !matches(this.#services, run, node, sentinel)) {
			current.set(key, { node, reported: false, sentinel, regions: [region] });
			return;
		}

		current.set(key, run);
		run.regions.push(region);
		if (sentinel === 'both') run.sentinel = 'both';

		const duplicate = run.reported || this.#reported.has(site);
		run.reported = true;
		this.#reported.add(site);
		if (!duplicate) this.pending.push({ run, node });
	}
}

/** Visit the first nullable receiver first so a shared chain reports its common root. */
function visitChain(tracker: CheckTracker, site: ESTree.ChainExpression, link: ESTree.Node) {
	let receiver: ESTree.Expression | ESTree.Super;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- A chain ends at its base expression.
	switch (link.type) {
		case 'MemberExpression':
			receiver = link.object;
			break;
		case 'CallExpression':
			receiver = link.callee;
			break;
		case 'TSNonNullExpression':
			visitChain(tracker, site, link.expression);
			return;
		default:
			return;
	}
	if (receiver.type === 'Super') return;
	visitChain(tracker, site, receiver);
	if (link.optional) tracker.presence(site, receiver);
}

function conditionOf(
	sourceCode: SourceCode,
	writes: ReadonlyMap<string, number>,
	expression: ESTree.Expression,
): Condition | null {
	let node = leadingOperand(expression, '&&');
	if (node.type === 'ChainExpression') return null;
	node = unwrap(node);
	while (node.type === 'UnaryExpression' && node.operator === '!') {
		if (node.argument.type === 'ChainExpression') return null;
		node = unwrap(node.argument);
	}

	if (node.type !== 'BinaryExpression' || node.left.type === 'PrivateIdentifier') {
		return referenceCondition(writes, node, 'truthy');
	}

	const { operator, left, right } = node;
	if (
		!isEquality(operator) ||
		left.type === 'ChainExpression' ||
		right.type === 'ChainExpression'
	) {
		return null;
	}

	const strict = isStrictEquality(operator);
	const absence =
		absenceComparison(sourceCode, left, right) ?? absenceComparison(sourceCode, right, left);
	if (absence !== null) {
		return referenceCondition(writes, absence.target, strict ? absence.kind : 'both');
	}

	const a = operandKey(left);
	const b = operandKey(right);
	if (a === null || b === null) return null;

	const first = version(left, a, writes);
	const second = version(right, b, writes);
	// Prefix the first operand with its length so literal text cannot shift the boundary.
	const pair =
		first < second ? `${first.length}:${first}${second}` : `${second.length}:${second}${first}`;
	return { node, key: `${strict ? '===' : '=='}${pair}`, sentinel: 'both' };
}

function referenceCondition(
	writes: ReadonlyMap<string, number>,
	receiver: ESTree.Expression,
	sentinel: Sentinel,
) {
	const node = unwrap(receiver);
	const key = referenceKey(node);
	return key === null ? null : { node, key: version(node, key, writes), sentinel };
}

/** Replacing any prefix changes the value a later member read observes. */
function version(expression: ESTree.Expression, key: string, writes: ReadonlyMap<string, number>) {
	if (writes.size === 0) return key;

	let change = writes.get(key) ?? 0;
	let node = unwrap(expression);
	while (node.type === 'MemberExpression' && node.object.type !== 'Super') {
		node = unwrap(node.object);
		const prefix = referenceKey(node);
		if (prefix !== null) change = Math.max(change, writes.get(prefix) ?? 0);
	}
	return change === 0 ? key : `@${change}:${key}`;
}

/** Keep tests in the enclosing sequence, and give each conditional arm and delayed body its own sequence. */
function regionOf(site: ESTree.Node, owned: WeakSet<ESTree.Node>) {
	let node = site;
	while (node.type !== 'Program') {
		if (owned.has(node)) return null;

		const { parent } = node;
		if (holdsStatements(parent)) return node;
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only execution boundaries split an expression.
		switch (parent.type) {
			case 'IfStatement':
			case 'ConditionalExpression':
				if (node !== parent.test) return node;
				break;
			case 'LogicalExpression':
				if (node === parent.right && !continuesChain(parent)) return node;
				break;
			case 'AwaitExpression':
			case 'YieldExpression':
			case 'ArrowFunctionExpression':
			case 'FunctionExpression':
			case 'FunctionDeclaration':
			case 'WhileStatement':
			case 'DoWhileStatement':
			case 'ForStatement':
			case 'ForOfStatement':
			case 'ForInStatement':
			case 'AssignmentPattern':
			case 'PropertyDefinition':
				return node;
			default:
				break;
		}
		node = parent;
	}
	return node;
}

/** Adjacent optional predicates can share a guard. A separate leading flag gates its own branch. */
function continuesChain({ operator, left }: ESTree.LogicalExpression) {
	if (operator !== '&&') return false;

	const leading = leadingOperand(left, '&&');
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only optional predicates extend the group.
	switch (leading.type) {
		case 'ChainExpression':
			return true;
		case 'BinaryExpression':
			return (
				leading.left.type === 'ChainExpression' || leading.right.type === 'ChainExpression'
			);
		default:
			return false;
	}
}

function matches(
	services: TypeServices | null,
	run: Run,
	node: ESTree.Expression,
	sentinel: Sentinel,
) {
	if (run.sentinel === sentinel) return true;
	if (run.sentinel === 'truthy') return isNullableObject(services, run.node);
	return sentinel === 'truthy'
		? isNullableObject(services, node)
		: run.sentinel === 'both' || sentinel === 'both';
}

function isNullableObject(services: TypeServices | null, node: ESTree.Expression) {
	if (services === null) return false;

	const type = typeAtLocation(services, node);
	if (type === null) return false;

	const { checker } = services;
	const present = checker.getNonNullableType(type);
	return present !== type && checker.isTypeAssignableTo(present, checker.getNonPrimitiveType());
}
