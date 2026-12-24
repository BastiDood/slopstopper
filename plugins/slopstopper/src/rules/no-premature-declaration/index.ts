import type { CreateRule, Context, ESTree, Range, SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { assertDefined } from '#assert.ts';
import {
	isNeverReassigned,
	isUnwrittenLocal,
	isValueUse,
	resolvedVariable,
} from '#ast/bindings.ts';
import { alwaysExits } from '#ast/decisions.ts';
import { unwrap } from '#ast/discriminant.ts';
import { indentation } from '#ast/layout.ts';
import { isStrictEquality } from '#ast/operators.ts';
import { controlOf, type Entry, ParagraphIndex } from '#ast/paragraphs.ts';
import { dropsComment, isWithin } from '#ast/ranges.ts';
import { typeAtLocation, typeServicesOf, type TypeServices, unionMembers } from '#type-services.ts';

const EXPRESSION_CONTINUATION_REGEX = /^(?:[([`+\-/<.!]|as$|satisfies$)/u;

export const NO_PREMATURE_DECLARATION = {
	meta: {
		type: 'suggestion',
		hasSuggestions: true,
		docs: {
			description: 'Place local declarations with the work that first uses them.',
		},
		messages: {
			premature:
				'`{{name}}` is first used on line {{line}}. Consider moving it closer only if delaying initialization preserves behavior and the inferred type.',
			'premature-call':
				'`{{name}}` is first used on line {{line}}. Consider moving the declaration closer to that use only if delaying or skipping the call preserves behavior. Keep it here if it must validate input, fail fast, or run before other work.',
			move: 'Move `{{name}}` to the work that first uses it on line {{line}}. Suppress this diagnostic if the current order is required.',
		},
		schema: [],
	},
	create(context, paragraphs = new ParagraphIndex(context.sourceCode)) {
		const { sourceCode } = context;
		const services = typeServicesOf(sourceCode);
		return paragraphs.visitor(entries => report(context, services, entries), 3);
	},
} satisfies CreateRule;

/** Checks single local constants that stand apart from the Paragraph where they are first consumed. */
function report(context: Context, services: TypeServices | null, entries: readonly Entry[]) {
	const { sourceCode } = context;
	let workBefore: number[] | undefined;
	for (const { owner, position, bindings, sharedInput } of entries) {
		if (owner.type !== 'VariableDeclaration' || owner.kind !== 'const') continue;

		const declaration = onlyElement(owner.declarations);
		const binding = onlyElement(bindings);
		if (
			declaration?.id.type !== 'Identifier' ||
			declaration.init === null ||
			binding === null
		) {
			continue;
		}

		const { firstUse, captured } = binding;
		if (firstUse === null || captured || firstUse.bodyOnly || sharedInput) continue;

		const { first } = assertDefined(entries[firstUse.position]);
		const { owner: target } = assertDefined(entries[first]);
		if (first <= position + 1 || target.loc.start.line <= owner.loc.end.line) {
			continue;
		}

		workBefore ??= interveningWork(entries);
		const work = assertDefined(workBefore[first]) - assertDefined(workBefore[position + 1]);
		if (work < 2) continue;

		const reason = placementReason(sourceCode, services, unwrap(declaration.init), work);
		if (reason === null) continue;

		const { id } = declaration;
		const data = { name: id.name, line: firstUse.line };

		if (reason === 'premature-call') {
			context.report({ node: id, messageId: reason, data });
			continue;
		}

		const { owner: beforeTarget } = assertDefined(entries[first - 1]);
		const edit = moveDeclaration(sourceCode, {
			initializer: declaration.init,
			owner,
			target,
			startsList: position === 0,
			afterControl: controlOf(beforeTarget) !== null,
		});
		context.report({
			node: id,
			messageId: reason,
			data,
			suggest:
				edit === null
					? []
					: [
							{
								messageId: 'move',
								data,
								fix: fixer => [
									fixer.removeRange(edit.from),
									fixer.replaceTextRange([edit.to, edit.to], edit.text),
								],
							},
						],
		});
	}
}

/** Counts work before each sibling. A guard alone can separate a cheap value from the work on the continuing path. */
function interveningWork(entries: readonly Entry[]) {
	const totals: number[] = [];
	let work = 0;
	for (const { owner } of entries) {
		totals.push(work);
		work += workOf(owner);
	}
	return totals;
}

function workOf(owner: Entry['owner']) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Other executable statements contribute one unit each.
	switch (owner.type) {
		case 'EmptyStatement':
		case 'FunctionDeclaration':
		case 'TSInterfaceDeclaration':
		case 'TSTypeAliasDeclaration':
			return 0;
		case 'IfStatement':
			return alwaysExits(owner.consequent) ? 2 : 1;
		default:
			return 1;
	}
}

/** An alias can preserve narrowing or snapshot a changing binding. Calls need stronger evidence. */
function placementReason(
	sourceCode: SourceCode,
	services: TypeServices | null,
	initializer: ESTree.Expression,
	work: number,
) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- All other initializers require a portable value.
	switch (initializer.type) {
		case 'Identifier':
			return null;
		case 'CallExpression':
			return work >= 4 && isUnclassifiedCall(sourceCode, services, initializer)
				? 'premature-call'
				: null;
		default:
			return isPortableValue(sourceCode, initializer) ? 'premature' : null;
	}
}

/** Limits uncertain calls to simple named operations and excludes calls known to start asynchronous work. */
function isUnclassifiedCall(
	sourceCode: SourceCode,
	services: TypeServices | null,
	call: ESTree.CallExpression,
) {
	const callee = unwrap(call.callee);
	if (call.optional || callee.type !== 'Identifier') return false;

	const variable = resolvedVariable(sourceCode, callee);
	if (variable !== null && !isNeverReassigned(variable)) return false;
	if (variable === null || variable.defs.length === 0) {
		if (isTimingGlobal(callee.name)) return false;
	} else if (variable.defs.some(({ node }) => startsDeferredWork(node))) {
		return false;
	}

	if (services !== null) {
		const type = typeAtLocation(services, call);
		if (
			type !== null &&
			unionMembers(type).some(
				member => typeof services.checker.getPropertyOfType(member, 'then') !== 'undefined',
			)
		) {
			return false;
		}
	}
	return call.arguments.every(
		argument => argument.type !== 'SpreadElement' && isPortableValue(sourceCode, argument),
	);
}

/** These globals observe time or start asynchronous work. Direct eval can read local bindings by name. */
function isTimingGlobal(name: string) {
	switch (name) {
		case 'Date':
		case 'eval':
		case 'fetch':
		case 'queueMicrotask':
		case 'requestAnimationFrame':
		case 'requestIdleCallback':
		case 'setInterval':
		case 'setTimeout':
			return true;
		default:
			return false;
	}
}

/** Whether a local function definition advertises asynchronous or suspended execution. */
function startsDeferredWork(node: ESTree.Node) {
	const fn = node.type === 'VariableDeclarator' && node.init !== null ? unwrap(node.init) : node;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only function definitions advertise deferred execution here.
	switch (fn.type) {
		case 'ArrowFunctionExpression':
			return fn.async;
		case 'FunctionDeclaration':
		case 'FunctionExpression':
			return fn.async || fn.generator;
		default:
			return false;
	}
}

/** Accepts values built from literals and stable local bindings, excluding property reads and spreads that take Snapshots. */
function isPortableValue(sourceCode: SourceCode, expression: ESTree.Expression): boolean {
	const node = unwrap(expression);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only the listed expressions have the shape of a movable value.
	switch (node.type) {
		case 'Literal':
			return true;
		case 'Identifier': {
			const variable = resolvedVariable(sourceCode, node);
			return (
				variable !== null &&
				isUnwrittenLocal(variable) &&
				!variable.references.some(
					({ init, identifier }) => init && identifier.range[0] > node.range[0],
				)
			);
		}
		case 'ArrayExpression':
			return node.elements.every(
				element =>
					element === null ||
					(element.type !== 'SpreadElement' && isPortableValue(sourceCode, element)),
			);
		case 'ObjectExpression':
			return node.properties.every(
				property =>
					property.type === 'Property' &&
					!property.computed &&
					property.kind === 'init' &&
					!property.method &&
					isPortableValue(sourceCode, property.value),
			);
		case 'BinaryExpression':
			// Only strict equality avoids observing mutable properties and invoking user coercions.
			return (
				isStrictEquality(node.operator) &&
				node.left.type !== 'PrivateIdentifier' &&
				isPortableValue(sourceCode, node.left) &&
				isPortableValue(sourceCode, node.right)
			);
		case 'TemplateLiteral':
			return node.expressions.length === 0;
		default:
			return false;
	}
}

interface Move {
	readonly initializer: ESTree.Expression;
	readonly owner: ESTree.VariableDeclaration;
	readonly target: ESTree.Node;
	readonly startsList: boolean;
	readonly afterControl: boolean;
}

/** Moves a declaration between complete lines in its list while preserving the intervening text. */
function moveDeclaration(sourceCode: SourceCode, move: Move) {
	if (!canDelay(sourceCode, move)) return null;

	const { owner, target, startsList, afterControl } = move;
	const { text, lines } = sourceCode;
	const start = lineStart(sourceCode, owner.loc.start.line);
	const end = lineStart(sourceCode, owner.loc.end.line + 1);
	const destination = lineStart(sourceCode, target.loc.start.line);
	const indent = indentation(sourceCode, owner);
	if (
		hasAdjacentCommentBefore(sourceCode, owner) ||
		hasAdjacentCommentBefore(sourceCode, target) ||
		dropsComment(sourceCode, { range: owner.range, kept: [] }) ||
		owner.loc.start.column !== indent.length ||
		text.slice(destination, target.range[0]) !== indent ||
		text.slice(owner.range[1], end).trim() !== ''
	) {
		return null;
	}

	const previous = sourceCode.getTokenBefore(owner);
	const next = sourceCode.getTokenAfter(owner);
	if (
		next?.type === 'String' ||
		(previous?.value !== ';' && next !== null && canContinueExpression(next))
	) {
		return null;
	}

	const last = sourceCode.getLastToken(owner);
	if (last?.value !== ';') {
		const targetFirst = sourceCode.getFirstToken(target);
		if (targetFirst !== null && canContinueExpression(targetFirst)) return null;
	}

	let endLine = owner.loc.end.line + 1;
	if (startsList || lines[owner.loc.start.line - 2]?.trim() === '') {
		while (endLine < target.loc.start.line && lines[endLine - 1]?.trim() === '') ++endLine;
	}

	const moved = text.slice(start, end);
	const newline = text.endsWith('\r\n', end) ? '\r\n' : '\n';
	return {
		from: [start, lineStart(sourceCode, endLine)] satisfies Range,
		to: destination,
		text:
			afterControl && lines[target.loc.start.line - 2]?.trim() !== ''
				? newline + moved
				: moved,
	};
}

/** Direct eval can read the declaration by name. A later read of an input may see a narrower type. */
function canDelay(sourceCode: SourceCode, { owner, initializer, target }: Move) {
	const { through, references } = sourceCode.getScope(owner);
	if (through.some(({ identifier }) => identifier.name === 'eval')) return false;

	const gap: Range = [owner.range[1], target.range[0]];
	for (const reference of references) {
		if (reference.identifier.name === 'eval') return false;
		if (!isWithin(reference.identifier.range, initializer.range) || !isValueUse(reference)) {
			continue;
		}

		const variable = reference.resolved;
		if (variable === null) return false;

		const definition = onlyElement(variable.defs);
		if (definition === null || definition.name.range[0] > owner.range[0]) return false;
		// In sloppy functions, arguments can alias parameters without a visible assignment.
		if (definition.type === 'Parameter' && !variable.scope.isStrict) return false;
		if (variable.references.some(({ identifier }) => isWithin(identifier.range, gap))) {
			return false;
		}
	}
	return true;
}

/** Removing or inserting a line here could change which statement a comment governs. */
function hasAdjacentCommentBefore(sourceCode: SourceCode, node: ESTree.Node) {
	const comment = sourceCode.getCommentsBefore(node).at(-1);
	return typeof comment !== 'undefined' && comment.loc.end.line + 1 >= node.loc.start.line;
}

function lineStart(sourceCode: SourceCode, line: number) {
	return sourceCode.getIndexFromLoc({ line, column: 0 });
}

/** Whether the token could attach to an expression on the preceding line through ASI. */
function canContinueExpression({ value }: ESTree.Token) {
	return EXPRESSION_CONTINUATION_REGEX.test(value);
}
