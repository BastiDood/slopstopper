import type {
	Context,
	CreateRule,
	ESTree,
	Fixer,
	Reference,
	SourceCode,
	Variable,
} from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { constReads, declaresValue } from '#ast/bindings.ts';
import {
	globalCollectionName,
	type TableKind,
	type TableShape,
	tableShapeOf,
} from '#ast/case-list.ts';
import { DecisionIndex, isSwitchTest } from '#ast/decisions.ts';
import { equalityRuns, unwrap } from '#ast/discriminant.ts';
import { hasNode } from '#ast/has-node.ts';
import {
	type ArrayEvidence,
	arrayEvidence,
	mayBuildArray,
	methodTarget,
} from '#ast/known-arrays.ts';
import { outermostWrapper } from '#ast/members.ts';
import { runsOnce } from '#ast/runs.ts';

import { CharacterIndex, characterCount } from './characters.ts';
import {
	initializedMap,
	isFunctionTable,
	type LookupShape,
	holdsHandlers,
	requiresSnapshot,
	tableValuesOf,
} from './tables.ts';
import { type TableRead, type TableUse, tableUse, onlyLookupUses } from './uses.ts';

/** What a case table does: test `membership`, look up `values`, or `dispatch` to the function it finds. */
type Operation = 'membership' | 'values' | 'dispatch';

/** A string of `characters` tests membership too, but a `switch` over single characters stays fast for longer. */
type Limits = Record<Operation | 'characters', number>;

/**
 * The largest number of entries that each operation turns into a `switch`. Above it, an array or an `||` chain that
 * tests membership becomes a `Set`, and other tables are left alone. The README explains how the benchmark set these.
 */
const LIMITS = { membership: 16, characters: 24, values: 16, dispatch: 24 } satisfies Limits;

/** The trap of a search for a value that can be `''`, as `charAt` returns past either end of a string. */
const EMPTY_ADVICE =
	" The searched value can be `''`, which the string search finds and no character case matches. Add a `case '':` where the code relies on that.";

/** A `const` that binds a name to an initializer and is read in this file only (see `constReads`). */
interface Binding {
	id: ESTree.BindingIdentifier;
	init: ESTree.Expression;
	variable: Variable;
	reads: Reference[];
}

/** A case table at or under its limit, which a `switch` replaces (see `lookupOf`). */
interface SwitchLookup {
	action: 'switch';
	shape: LookupShape;
	operation: Operation;
	advice: string;
}

/** A membership array above its limit, which a `Set` replaces (see `lookupOf`). */
interface SetLookup {
	action: 'set';
	shape: LookupShape;
}

type Lookup = SwitchLookup | SetLookup;

/**
 * Reports a constant table that a `switch` in its own function replaces: an `||` chain of `===` comparisons against one
 * discriminant, or an array, `Set`, `Map`, or object literal whose keys a `switch` case can name and whose every read
 * tests membership, looks up a value, or calls the function it finds. Each operation has a limit on the entries. Above
 * the `membership` limit, an array or a chain becomes a `Set` instead. An array that is not such a table, but that is
 * only searched with `.includes` more than once or inside a function or loop, becomes a `Set` too. A string literal that
 * is only searched for single characters is a table of its `characters`. Tests owned by
 * `prefer-switch` are left to that rule. A frozen export stays for other modules, so local lookups are reported individually.
 */
export const PREFER_SWITCH_LOOKUP = {
	meta: {
		type: 'suggestion',
		fixable: 'code',
		hasSuggestions: true,
		docs: {
			description:
				'Prefer a `switch` in a function over constant lookup tables, strings used as sets of characters, and `||` chains of `===` comparisons, and a `Set` over large or computed arrays searched with `.includes`.',
		},
		messages: {
			'switch-guarded':
				'Consider a switch on `{{discriminant}}` with a separate guard for each case. Preserve short-circuit evaluation and the fallback for falsy results.',
			switchChain:
				'Replace this chain of {{count}} `===` comparisons with a `switch` on `{{discriminant}}` whose fall-through cases return `true`, extracted into a function.',
			setChain:
				'Replace this chain of {{count}} `===` comparisons on `{{discriminant}}` with one `.has` call on a module-level `Set`, since it exceeds the `membership` limit of {{limit}}.',
			switchMembership: `Replace this {{table}} of {{count}} entries with a \`switch\` ${switchCases('membership')}, extracted into a function.{{advice}}`,
			switchValues: `Replace this {{table}} of {{count}} entries with a \`switch\` ${switchCases('values')}, extracted into a function.{{advice}}`,
			switchDispatch: `Replace this {{table}} of {{count}} handlers with a \`switch\` ${switchCases('dispatch')}, extracted into a function.{{advice}}`,
			switchCharacters: `Replace this search in a string of {{count}} distinct characters with a \`switch\` ${switchCases('membership')}, extracted into a function.{{advice}}`,
			switchExportedHandlers:
				'Consider replacing this exported table of {{count}} functions with a selector whose exhaustive `switch` returns the corresponding function. Preserve function identity and any required receiver.',
			switchExportedLookup:
				'Replace this lookup in the exported table `{{name}}` of {{count}} entries with a `switch` {{how}}, extracted into a function. Other modules can keep reading the table.{{advice}}',
			preferSet:
				'`{{name}}` is only searched for membership. Make it a `Set` and call `.has`.',
			suggestSet:
				'Make `{{name}}` a `Set` and call `.has`. Suppress the diagnostic instead if `{{name}}` can be a string, whose `.includes` searches for a substring, or an array that code changes through another name.',
			hoistSet:
				'Hoist this array of {{count}} values into a module-level `Set` and call `.has`, since it exceeds the `membership` limit of {{limit}}.',
		},
		schema: [],
	},

	create(context, decisions = new DecisionIndex(context.sourceCode)) {
		const reportedAliases = new Set<ESTree.VariableDeclarator>();
		const searchedArrays: (() => void)[] = [];
		const characters = new CharacterIndex(decisions.bindings);

		return {
			LogicalExpression: node => checkChain(context, decisions, node),
			VariableDeclarator(node) {
				checkBinding(context, decisions, node, reportedAliases, searchedArrays);
				checkBoundString(context, characters, node);
			},
			ArrayExpression: node => checkInline(context, decisions, node),
			ObjectExpression: node => checkInline(context, decisions, node),
			NewExpression: node => checkInline(context, decisions, node),
			CallExpression(node) {
				checkInline(context, decisions, node);
				checkInlineString(context, characters, node);
			},
			'Program:exit'() {
				for (const check of searchedArrays) check();
			},
		};
	},
} satisfies CreateRule;

/** Reports each run of `===` comparisons against one discriminant in the outermost `||` chain of a test. */
function checkChain(context: Context, decisions: DecisionIndex, node: ESTree.LogicalExpression) {
	if (node.operator !== '||') return;

	const { parent } = node;
	if (parent.type === 'LogicalExpression' && parent.operator === '||') return;

	if (isSwitchTest(decisions, node)) return;

	const runs = equalityRuns(decisions.isCaseComparand, node);
	for (const { first, last, count, discriminant, guarded } of runs) {
		const lookup = count <= LIMITS.membership ? 'switchChain' : 'setChain';
		context.report({
			loc: { start: first.loc.start, end: last.loc.end },
			messageId: guarded ? 'switch-guarded' : lookup,
			data: {
				discriminant: context.sourceCode.getText(discriminant),
				count,
				limit: LIMITS.membership,
			},
		});
	}
}

/** Reports a local literal lookup, or defers a computed-array check until literal aliases have been handled. */
function checkBinding(
	context: Context,
	decisions: DecisionIndex,
	declarator: ESTree.VariableDeclarator,
	reportedAliases: Set<ESTree.VariableDeclarator>,
	searchedArrays: (() => void)[],
) {
	const { init } = declarator;
	if (init === null) return;

	const { sourceCode } = context;
	const value = unwrap(init);
	const emptyMap =
		value.type === 'NewExpression' &&
		value.arguments.length === 0 &&
		globalCollectionName(sourceCode, value) === 'Map';
	let shape: LookupShape | null = emptyMap ? null : tableShapeOf(sourceCode, value);
	if (shape === null && !emptyMap && !mayBuildArray(init)) return;

	const bound = constReads(sourceCode, declarator);
	if (bound === null) return;
	if (bound.exported) {
		if (shape?.frozen === true) {
			checkExportedTable(context, decisions, shape, bound.reads);
		} else if (
			shape?.kind === 'object' &&
			shape.entries >= 2 &&
			shape.entries <= LIMITS.dispatch &&
			isFunctionTable(decisions.bindings, shape.list) &&
			onlyLookupUses(sourceCode, 'object', bound.reads)
		) {
			context.report({
				node: bound.id,
				messageId: 'switchExportedHandlers',
				data: { count: shape.entries },
			});
		}
		return;
	}

	let references = bound.reads;
	if (emptyMap) {
		const map = initializedMap(
			sourceCode,
			decisions.isCaseComparand,
			bound.declaration,
			references,
		);
		if (map === null) return;
		({ shape, remaining: references } = map);
	}

	const binding = { ...bound, init } satisfies Binding;
	if (shape === null) {
		const members: ESTree.MemberExpression[] = [];
		for (const { identifier } of references) {
			const use = tableUse(sourceCode, 'array', identifier);
			if (use?.kind !== 'includes') return;
			members.push(use.member);
		}
		searchedArrays.push(() => {
			if (!reportedAliases.has(declarator)) checkSearchedArray(context, binding, members);
		});
		return;
	}

	const aliases: ESTree.VariableDeclarator[] = [];
	const reads: TableRead[] = [];
	if (!onlyLookupUses(sourceCode, shape.kind, references, { reads, aliases })) return;
	if (reads.every(({ node, use }) => isAuxiliary(use) || isSwitchTest(decisions, node))) {
		return;
	}

	const uses = reads.map(({ use }) => use);
	const lookup = lookupOf(sourceCode, decisions, shape, uses, false);
	if (lookup?.action === 'switch') {
		for (const alias of aliases) reportedAliases.add(alias);
		reportSwitch(context, binding.id, lookup);
	} else if (aliases.length === 0 && lookup?.action === 'set') {
		const members = includesMembers(uses);
		if (members === null) {
			context.report({
				node: binding.id,
				messageId: 'preferSet',
				data: { name: binding.id.name },
			});
		} else {
			reportSet(context, binding, members, 'fresh');
		}
	} else if (shape.kind === 'array' && aliases.length === 0) {
		const members = includesMembers(uses);
		if (members !== null) checkSearchedArray(context, binding, members);
	}
}

/**
 * Reports a constant string that is only searched for single characters. A string cannot change, so an exported one stays
 * for other modules, and its local searches are reported individually.
 */
function checkBoundString(
	context: Context,
	characters: CharacterIndex,
	declarator: ESTree.VariableDeclarator,
) {
	const { init } = declarator;
	const count = init === null ? null : characterCount(unwrap(init));
	if (count === null || count > LIMITS.characters) return;

	const { sourceCode } = context;
	const bound = constReads(sourceCode, declarator);
	if (bound === null) return;
	if (bound.exported) {
		for (const { identifier } of bound.reads) {
			const use = tableUse(sourceCode, 'array', identifier);
			const evidence = use === null ? null : characters.searched(identifier, use);
			if (evidence === null) continue;
			context.report({
				node: identifier,
				messageId: 'switchExportedLookup',
				data: {
					name: identifier.name,
					count,
					how: switchCases('membership'),
					advice: evidence === 'empty' ? EMPTY_ADVICE : '',
				},
			});
		}
		return;
	}

	const reads: TableRead[] = [];
	// A string shares its searches with an array. A position read, such as `TEXT[i]`, supplies no evidence below.
	if (!onlyLookupUses(sourceCode, 'array', bound.reads, { reads, aliases: [] })) return;

	const searches = reads.filter(({ use }) => !isAuxiliary(use));
	if (searches.length === 0) return;

	let advice = '';
	for (const { node, use } of searches) {
		const evidence = characters.searched(node, use);
		if (evidence === null) return;
		if (evidence === 'empty') advice = EMPTY_ADVICE;
	}
	context.report({ node: bound.id, messageId: 'switchCharacters', data: { count, advice } });
}

/** Exported frozen containers stay in place. Report only local lookups whose keys or indices cannot change. */
function checkExportedTable(
	context: Context,
	decisions: DecisionIndex,
	shape: TableShape,
	reads: readonly Reference[],
) {
	const { sourceCode } = context;
	const tableReads: TableRead[] = [];
	for (const { identifier } of reads) {
		const use = tableUse(sourceCode, shape.kind, identifier);
		if (use !== null) tableReads.push({ node: identifier, use });
	}

	const lookup = lookupOf(
		sourceCode,
		decisions,
		shape,
		tableReads.map(({ use }) => use),
		true,
	);
	if (lookup?.action !== 'switch') return;

	const { operation, advice } = lookup;
	for (const { node: identifier, use } of tableReads) {
		if (replacesUse(operation, use) && !isSwitchTest(decisions, identifier)) {
			context.report({
				node: identifier,
				messageId: 'switchExportedLookup',
				data: {
					name: identifier.name,
					count: shape.entries,
					how: switchCases(operation),
					advice,
				},
			});
		}
	}
}

/** Whether the switch for the dominant operation replaces this read. */
function replacesUse(operation: Operation, { kind }: TableUse) {
	switch (kind) {
		case 'membership':
		case 'includes':
			return operation === 'membership';
		case 'value':
		case 'guard':
			return operation === 'values';
		case 'call':
			return operation === 'dispatch';
		case 'size':
		case 'type':
			return false;
	}
}

function isAuxiliary({ kind }: TableUse) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Other uses select an entry.
	switch (kind) {
		case 'size':
		case 'type':
			return true;
		default:
			return false;
	}
}

/** How a report describes the cases of the `switch` that replaces a table of the given operation. */
function switchCases(operation: Operation) {
	switch (operation) {
		case 'membership':
			return 'that tests membership';
		case 'values':
			return 'that returns each value';
		case 'dispatch':
			return 'whose cases call each handler';
	}
}

/** Reports a table written where it is read. A bound table is left to checkBinding. */
function checkInline(
	context: Context,
	decisions: DecisionIndex,
	node:
		| ESTree.ArrayExpression
		| ESTree.ObjectExpression
		| ESTree.NewExpression
		| ESTree.CallExpression,
) {
	const { sourceCode } = context;
	const { parent } = outermostWrapper(node);
	if (parent.type === 'VariableDeclarator' && parent.id.type !== 'ObjectPattern') {
		return;
	}

	const shape = tableShapeOf(sourceCode, node);
	if (shape === null) return;

	const use = tableUse(sourceCode, shape.kind, node);
	if (use === null || isSwitchTest(decisions, node)) return;

	const lookup = lookupOf(sourceCode, decisions, shape, [use], false);
	if (lookup === null) return;
	switch (lookup.action) {
		case 'switch':
			reportSwitch(context, node, lookup);
			return;
		case 'set':
			context.report({
				node,
				messageId: 'hoistSet',
				data: { count: lookup.shape.entries, limit: LIMITS.membership },
			});
	}
}

/** Reports a search for a single character in a string literal that is written at the search. */
function checkInlineString(
	context: Context,
	characters: CharacterIndex,
	{ callee }: ESTree.CallExpression,
) {
	const target = methodTarget(callee);
	if (target === null) return;

	const node = unwrap(target.object);
	const count = characterCount(node);
	if (count === null || count > LIMITS.characters) return;

	const use = tableUse(context.sourceCode, 'array', node);
	const evidence = use === null ? null : characters.searched(node, use);
	if (evidence === null) return;
	context.report({
		node,
		messageId: 'switchCharacters',
		data: { count, advice: evidence === 'empty' ? EMPTY_ADVICE : '' },
	});
}

/** Applies the operation limit and proves that the keys or indices can label cases. */
function lookupOf(
	sourceCode: SourceCode,
	{ isCaseComparand }: DecisionIndex,
	shape: LookupShape,
	uses: readonly TableUse[],
	exported: boolean,
): Lookup | null {
	const profile = operationOf(uses);
	if (profile === null) return null;

	const { operation, receiver, predicate } = profile;
	const aboveLimit = shape.entries > LIMITS[operation];
	if (aboveLimit && (shape.kind !== 'array' || operation !== 'membership' || predicate)) {
		return null;
	}

	const values = tableValuesOf(sourceCode, isCaseComparand, shape, uses, exported);
	if (values === null) return null;
	if (aboveLimit) return { action: 'set', shape };
	if (operation === 'dispatch' && !holdsHandlers(sourceCode, values)) return null;

	let advice = '';
	if (values.some(value => requiresSnapshot(value))) {
		advice += ' Preserve the identity, evaluation order, and effects of the original entries.';
	}
	if (receiver && values.some(value => value.type !== 'ArrowFunctionExpression')) {
		advice += ' Preserve the original receiver when calling each handler.';
	}
	return { action: 'switch', shape, operation, advice };
}

/**
 * What a table does, judged by every read of it, or `null` when the reads only read the size or the type. A table
 * whose found value is called dispatches, and its membership tests and guards protect the call; a value read beside a
 * call rules it out. Otherwise a value read or a guard makes it a value table, and only membership tests make it a
 * membership table.
 */
function operationOf(uses: readonly TableUse[]) {
	let operation: Operation | 'guard' | null = null;
	let receiver = false;
	let predicate = false;
	for (const use of uses) {
		if (use.selection === 'predicate') predicate = true;
		switch (use.kind) {
			case 'call':
				if (operation === 'values') return null;
				operation = 'dispatch';
				receiver ||= use.receiver;
				break;
			case 'value':
				if (operation === 'dispatch') return null;
				operation = 'values';
				break;
			case 'guard':
				if (operation === null || operation === 'membership') operation = 'guard';
				break;
			case 'membership':
			case 'includes':
				operation ??= 'membership';
				break;
			case 'size':
			case 'type':
				break;
		}
	}

	return operation === null
		? null
		: { operation: operation === 'guard' ? 'values' : operation, receiver, predicate };
}

function reportSwitch(
	context: Context,
	node: ESTree.Node,
	{ shape, operation, advice }: SwitchLookup,
) {
	context.report({
		node,
		messageId: switchMessage(operation),
		data: { table: tableName(shape.kind), count: shape.entries, advice },
	});
}

/** How a report names the container of a table. */
function tableName(kind: TableKind) {
	switch (kind) {
		case 'array':
			return 'array';
		case 'set':
			return '`Set`';
		case 'map':
			return '`Map`';
		case 'object':
			return 'object';
	}
}

function switchMessage(operation: Operation) {
	switch (operation) {
		case 'membership':
			return 'switchMembership';
		case 'values':
			return 'switchValues';
		case 'dispatch':
			return 'switchDispatch';
	}
}

/**
 * Reports an array that is not a case table but is only searched with `A.includes(x)`, when the search runs more than
 * once: there are several reads, or the one read can run repeatedly (see `runsOnce`). The initializer must build an
 * array (see `arrayEvidence`). The reads are checked first, because that check is cheaper.
 */
function checkSearchedArray(
	context: Context,
	binding: Binding,
	members: readonly ESTree.MemberExpression[],
) {
	const only = onlyElement(binding.reads);
	if (only !== null && runsOnce(only, binding.variable.scope)) return;

	const evidence = arrayEvidence(context.sourceCode, binding.init);
	if (evidence !== null) reportSet(context, binding, members, evidence);
}

/** The member of every `A.includes(k)` read, or `null` when some read tests membership another way or does not. */
function includesMembers(uses: readonly TableUse[]) {
	const members: ESTree.MemberExpression[] = [];
	for (const use of uses) {
		if (use.kind !== 'includes') return null;
		members.push(use.member);
	}
	return members;
}

/**
 * Reports an array that should be a `Set`. The rewrite wraps the initializer in `new Set(items)` and renames every
 * `.includes` to `.has`, which compares the same way (SameValueZero). It exists only when every read is an `.includes`
 * call, the binding has no type annotation, which would no longer fit, and `Set` names the global. It is an autofix
 * for an array that no other name holds, and a suggestion when the initializer can be a string or another name's
 * array (see `arrayEvidence`).
 */
function reportSet(
	context: Context,
	{ id, init }: Binding,
	members: readonly ESTree.MemberExpression[],
	evidence: ArrayEvidence,
) {
	const { sourceCode } = context;
	const descriptor = { node: id, messageId: 'preferSet', data: { name: id.name } } as const;
	const annotated = hasNode(id.typeAnnotation);
	if (annotated || declaresValue(sourceCode.getScope(init), 'Set')) {
		context.report(descriptor);
		return;
	}

	switch (evidence) {
		case 'fresh':
			context.report({
				...descriptor,
				fix: fixer => setRewrite(sourceCode, fixer, init, members),
			});
			return;
		case 'possible':
			context.report({
				...descriptor,
				suggest: [
					{
						messageId: 'suggestSet',
						data: { name: id.name },
						fix: fixer => setRewrite(sourceCode, fixer, init, members),
					},
				],
			});
	}
}

/**
 * Wraps an array initializer in `new Set(items)` and renames each `.includes` to `.has`. A computed key such as
 * `['includes']` keeps its quotes.
 */
function setRewrite(
	sourceCode: SourceCode,
	fixer: Fixer,
	init: ESTree.Expression,
	members: readonly ESTree.MemberExpression[],
) {
	return [
		fixer.insertTextBefore(init, 'new Set('),
		fixer.insertTextAfter(init, ')'),
		...members.map(({ property, computed }) => {
			const quote = computed ? sourceCode.getText(property).charAt(0) : '';
			return fixer.replaceText(property, `${quote}has${quote}`);
		}),
	];
}
