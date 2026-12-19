import type { ESTree, Reference, SourceCode, Variable, Visitor } from '@oxlint/plugins';

import { assertDefined } from '#assert.ts';
import { isValueUse } from '#ast/bindings.ts';
import { propertyName } from '#ast/property-keys.ts';
import { enclosingOwner, isWithin } from '#ast/ranges.ts';

type Statement = ESTree.Statement | ESTree.Directive;

interface Binding {
	readonly firstUse: {
		readonly position: number;
		readonly line: number;
		bodyOnly: boolean;
	} | null;
	readonly captured: boolean;
}

type Boundary =
	| 'preserve'
	| 'loop-setup'
	| 'derivation'
	| 'inputs'
	| 'validation'
	| 'iteration'
	| 'construction'
	| 'result'
	| 'after-control'
	| 'independent-control';

/** One sibling and the ordinal of the first statement in its inferred Paragraph. */
export interface Entry {
	readonly owner: Statement;
	readonly position: number;
	readonly first: number;
	readonly bindings: readonly Binding[];
	readonly sharedInput: boolean;
	readonly boundary: Boundary;
}

interface Sibling extends Entry {
	readonly bindings: Binding[];
	sharedInput: boolean;
	capture: number;
	/** Nearest local declarations read by the expression or control header, and written by this statement. */
	input: number;
	construction: number;
	first: number;
	boundary: Boundary;
}

// Both rules visit the same immutable AST. Hold no list alive after its node is collected.
const files = new WeakMap<SourceCode, WeakMap<readonly Statement[], readonly Entry[]>>();

/** Analyze each executable Statement List independently. Module declarations have different ordering rules. */
// oxlint-disable-next-line slopstopper/prefer-class-over-factory -- Both lint engines enumerate own visitor properties.
export function paragraphVisitor(
	sourceCode: SourceCode,
	inspect: (list: readonly Entry[]) => void,
	minimum: number,
) {
	const paragraphs = cacheFor(sourceCode);

	return {
		BlockStatement({ body }: ESTree.BlockStatement) {
			visit(body);
		},
		StaticBlock({ body }: ESTree.StaticBlock) {
			visit(body);
		},
		SwitchCase({ consequent }: ESTree.SwitchCase) {
			visit(consequent);
		},
	} satisfies Visitor;

	function visit(statements: readonly Statement[]) {
		if (statements.length < minimum) return;

		const known = paragraphs.get(statements);
		if (typeof known !== 'undefined') return inspect(known);

		const list = analyzeParagraphs(sourceCode, statements);
		paragraphs.set(statements, list);
		inspect(list);
	}
}

function cacheFor(sourceCode: SourceCode) {
	const known = files.get(sourceCode);
	if (typeof known !== 'undefined') return known;

	const cache = new WeakMap<readonly Statement[], readonly Entry[]>();
	files.set(sourceCode, cache);
	return cache;
}

function analyzeParagraphs(sourceCode: SourceCode, statements: readonly Statement[]) {
	const list = statements.map<Sibling>((owner, position) => ({
		owner,
		position,
		bindings: [],
		sharedInput: false,
		capture: -1,
		input: -1,
		construction: -1,
		first: position,
		boundary: 'preserve',
	}));
	recordBindings(sourceCode, list);
	markInputs(list);
	groupStatements(list);
	return list;
}

function recordBindings(sourceCode: SourceCode, list: readonly Sibling[]) {
	for (const { owner, position, bindings } of list) {
		if (owner.type !== 'VariableDeclaration') continue;
		switch (owner.kind) {
			case 'var':
			case 'using':
			case 'await using':
				continue;
			case 'const':
			case 'let':
				break;
		}
		for (const declaration of owner.declarations) {
			for (const variable of sourceCode.getDeclaredVariables(declaration)) {
				bindings.push(recordUses(list, position, variable));
			}
		}
	}
}

/** Attribute each local reference to its enclosing sibling once. A callback capture is no immediate consumption. */
function recordUses(list: readonly Sibling[], position: number, { references, scope }: Variable) {
	let firstUse: Binding['firstUse'] = null;
	let captured = false;
	for (const reference of references) {
		if (reference.init || (!reference.isWrite() && !isValueUse(reference))) continue;

		const { identifier, from } = reference;
		const user = enclosingOwner(list, identifier);
		if (from.variableScope !== scope.variableScope) {
			if (user !== null) user.capture = Math.max(user.capture, position);
			captured = true;
			continue;
		}
		if (user === null || user.position <= position) {
			captured = true;
			continue;
		}

		const builds = isConstruction(reference);
		const direct = inExpression(user.owner, identifier);
		const bodyOnly = !builds && !direct && controlOf(user.owner) !== 'iteration';

		if (firstUse === null || user.position < firstUse.position) {
			firstUse = { position: user.position, line: identifier.loc.start.line, bodyOnly };
		} else if (firstUse.position === user.position && !bodyOnly) {
			firstUse.bodyOnly = false;
		}
		if (builds) user.construction = Math.max(position, user.construction);
		if (direct) user.input = Math.max(position, user.input);
	}
	return { firstUse, captured };
}

function isConstruction(reference: Reference) {
	if (reference.isWrite()) return true;

	const { identifier } = reference;
	const member = identifier.parent;
	if (member.type !== 'MemberExpression' || member.object !== identifier) return false;

	const { parent } = member;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only direct writes and mutating calls build a value.
	switch (parent.type) {
		case 'AssignmentExpression':
			return parent.left === member;
		case 'UpdateExpression':
			return true;
		case 'CallExpression':
			if (parent.callee !== member) return false;
			switch (propertyName(member.property, member.computed)) {
				case null:
					return false;
				case 'push':
				case 'unshift':
				case 'set':
				case 'add':
				case 'append':
					return true;
				default:
					return false;
			}
		default:
			return false;
	}
}

/** A read in a control body does not determine whether the body runs. */
function inExpression(statement: Statement, { range }: ESTree.Node) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only controls have a separate header.
	switch (statement.type) {
		case 'IfStatement':
		case 'WhileStatement':
		case 'DoWhileStatement':
			return isWithin(range, statement.test.range);
		case 'SwitchStatement':
			return isWithin(range, statement.discriminant.range);
		case 'ForOfStatement':
		case 'ForInStatement':
			return isWithin(range, statement.right.range);
		case 'ForStatement':
			return !isWithin(range, statement.body.range);
		case 'TryStatement':
			return false;
		default:
			return true;
	}
}

/** Keep adjacent inputs of a common consumer together only when the run leads straight to it. */
function markInputs(list: readonly Sibling[]) {
	// Walking backwards, end is the consumer of the run immediately to our right.
	let end = list.length - 1;
	for (let position = list.length - 2; position >= 0; --position) {
		const current = assertDefined(list[position]);
		if (!feedsRun(current.bindings, end)) {
			end = position;
			continue;
		}
		current.sharedInput = position + 1 < end;
	}
}

function feedsRun(bindings: readonly Binding[], end: number) {
	return bindings.some(({ firstUse }) => firstUse !== null && firstUse.position <= end);
}

/** Carry the start of the preceding declaration run independently of the current Paragraph. */
function groupStatements(list: readonly Sibling[]) {
	let runStart = 0;
	for (let index = 1; index < list.length; ++index) {
		const previous = assertDefined(list[index - 1]);
		const current = assertDefined(list[index]);
		current.boundary = boundaryOf(previous, current, runStart);
		if (joinsParagraph(current.boundary)) current.first = previous.first;
		if (
			previous.owner.type !== 'VariableDeclaration' ||
			current.owner.type !== 'VariableDeclaration'
		) {
			runStart = index;
		}
	}
}

/** Loop setup belongs to the consuming Paragraph even when the loop header never reads it. */
function joinsParagraph(boundary: Boundary) {
	switch (boundary) {
		case 'preserve':
		case 'after-control':
		case 'independent-control':
			return false;
		case 'loop-setup':
		case 'derivation':
		case 'inputs':
		case 'validation':
		case 'iteration':
		case 'construction':
		case 'result':
			return true;
	}
}

/** A completed control closes its Paragraph before a new declaration or another loop. */
function boundaryOf(
	{ owner: before, first, position, sharedInput, bindings }: Entry,
	{ owner, input, construction, capture, position: next }: Sibling,
	runStart: number,
): Boundary {
	if (owner.type === 'VariableDeclaration') {
		if (controlOf(before) !== null) return 'after-control';
		if (before.type !== 'VariableDeclaration') return 'preserve';
		if (input === position) return 'derivation';
		return sharedInput ? 'inputs' : 'preserve';
	}

	const prior = controlOf(before);
	const control = controlOf(owner);
	if (prior === 'iteration') return control === null ? 'preserve' : 'after-control';
	if (first === position && before.type !== 'VariableDeclaration') return 'preserve';
	if (construction >= first) return 'construction';
	if (control === null) {
		return input >= first && prior === null ? resultBoundary(before, owner) : 'preserve';
	}
	if (input >= first) return control === 'try' ? 'preserve' : control;
	if (control === 'iteration' && bindings.some(({ firstUse }) => firstUse?.position === next)) {
		return 'loop-setup';
	}
	// Interleaved inputs and callback reads do not prove independence.
	return input >= runStart || capture >= runStart || bindings.length === 0
		? 'preserve'
		: 'independent-control';
}

export function controlOf(node: Statement) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Other statements do not introduce control flow here.
	switch (node.type) {
		case 'IfStatement':
		case 'SwitchStatement':
			return 'validation';
		case 'TryStatement':
			return 'try';
		case 'ForStatement':
		case 'ForInStatement':
		case 'ForOfStatement':
		case 'WhileStatement':
		case 'DoWhileStatement':
			return 'iteration';
		default:
			return null;
	}
}

function resultBoundary(before: Statement, owner: Statement): Boundary {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only immediate exits and calls consume results here.
	switch (owner.type) {
		case 'ReturnStatement':
			return before.type === 'VariableDeclaration' ? 'result' : 'preserve';
		case 'ThrowStatement':
			return 'result';
		case 'ExpressionStatement':
			return before.type === 'VariableDeclaration' &&
				owner.expression.type === 'CallExpression'
				? 'result'
				: 'preserve';
		default:
			return 'preserve';
	}
}
