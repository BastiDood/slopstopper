import {
	type Context,
	defineRule,
	type ESTree,
	type Fix,
	type Reference,
	type Scope,
	type SourceCode,
	type Variable,
} from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { LocalValues } from '#ast/array-values.ts';
import { findVariable } from '#ast/bindings.ts';
import { isCallee, isWriteTarget, outermostWrapper } from '#ast/members.ts';
import { isReservedWord } from '#ast/names.ts';
import { isEquality } from '#ast/operators.ts';
import { isOptionalParameter } from '#ast/parameters.ts';
import { dropsComment, isWithin } from '#ast/ranges.ts';
import { typeAtLocation, type TypeServices, typeServicesOf, unionMembers } from '#type-services.ts';

import {
	canMoveProjection,
	earlyProjection,
	hasConsecutivePatterns,
	isProjectedOutput,
	projectedLocal,
	type Projection,
} from './projection.ts';

const LEADING_HORIZONTAL_WHITESPACE_REGEX = /^[\t ]*/u;

/**
 * Where a binding takes the destructuring pattern: a declarator or a parameter, an arrow parameter without parentheses,
 * which needs them around the pattern, or a parameter of a function whose `'use strict'` directive forbids the pattern.
 */
type Binding = 'local' | 'loop' | 'parameter' | 'bareArrowParameter' | 'strictParameter';

/** A static property read off the binding, as in `x.p`, with the scope that reads it. */
interface PropertyRead {
	member: ESTree.MemberExpression;
	name: string;
	scope: Scope;
	/** Whether the read is a narrowing test: compared, checked with `in` or `typeof`, or a `switch` discriminant. */
	isNarrowing: boolean;
}

/** The property reads of a binding whose every use reads a property, with its distinct property names in the order of their first read. */
interface Reads {
	reads: PropertyRead[];
	names: string[];
	projection: Projection | null;
}

/** A binding that destructuring can rewrite, with its reads and the kind of its binding. */
interface Candidate extends Reads {
	variable: Variable;
	id: ESTree.BindingIdentifier;
	binding: Binding;
}

/** A candidate's destructuring: its pattern, and the local name that replaces each read of a property. */
interface Rewrite {
	candidate: Candidate;
	pattern: string;
	localOf: (name: string) => string | Variable;
}

interface ParameterSite {
	type: 'parameter';
	body: ESTree.BlockStatement | ESTree.Expression | null;
}

interface LoopSite {
	type: 'loop';
	body: ESTree.Statement;
}

type Site = ParameterSite | LoopSite | ESTree.VariableDeclaration;

/**
 * Reports a function parameter or `const` binding whose every use reads a static property off it, as in `x.p`, in
 * favor of destructuring it where it is bound. A use that takes the value whole exempts the binding (see
 * `propertyRead`), and so does a narrowing read, unless type information proves that destructuring type-checks (see
 * `findCandidate`).
 *
 * Destructuring reads each property once, at the binding, while `x.p` reads it at each use, so a mutation, a getter, or
 * a `Proxy` in between changes the result. The rule cannot prove that none happens, so the rewrite is a suggestion.
 */
export const DESTRUCTURE_ON_SIGHT = defineRule({
	meta: {
		type: 'suggestion',
		hasSuggestions: true,
		docs: {
			description: 'Destructure a binding whose every use reads a property off it.',
		},
		messages: {
			destructure:
				'Destructure `{{name}}` where it is bound, since every use reads a property.',
			destructureProjection: 'Move the destructuring of `{{name}}` to where it is bound.',
			destructureOutput:
				'Choose whether this loop needs the whole `{{name}}` or only its destructured fields. The loop stores it whole in multiple output records.',
			destructureInto:
				'Destructure `{{name}}` into `{{pattern}}`. If the object is a `Proxy` or has getters or properties that change between the binding and its reads, suppress this diagnostic.',
			destructureParameters:
				'Destructure `{{property}}` out of `{{names}}` where they are bound, since every use reads it.',
			destructureParametersInto:
				'Destructure `{{property}}` out of `{{names}}` under their own names. If an object is a `Proxy` or has getters or properties that change between the binding and its reads, suppress this diagnostic.',
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		const services = typeServicesOf(sourceCode);

		return {
			ArrowFunctionExpression: node => checkFunction(context, services, node),
			FunctionDeclaration: node => checkFunction(context, services, node),
			FunctionExpression: node => checkFunction(context, services, node),
			VariableDeclarator(node) {
				const { id, parent } = node;
				if (
					parent.type !== 'VariableDeclaration' ||
					parent.kind !== 'const' ||
					parent.parent.type === 'ExportNamedDeclaration'
				) {
					return;
				}

				let site: Site;
				if (parent.parent.type === 'ForOfStatement') {
					site = { type: 'loop', body: parent.parent.body };
				} else {
					if (node.init === null) return;
					site = parent;
				}

				for (const variable of sourceCode.getDeclaredVariables(node)) {
					const identifier = onlyElement(variable.identifiers);
					if (identifier === null || outermostBindingPattern(identifier) !== id) continue;

					const result = findCandidate(sourceCode, services, variable, identifier, site);
					if (result === null) continue;
					if (typeof result === 'string') {
						context.report({
							node: identifier,
							messageId: result,
							data: { name: identifier.name },
						});
					} else {
						reportCandidate(context, {
							...result,
							variable,
							id: identifier,
							binding: site.type === 'loop' ? 'loop' : 'local',
						});
					}
				}
			},
		};
	},
});

/** Reports the parameters of a function that make candidates, grouping those that each read only the same property. */
function checkFunction(
	context: Context,
	services: TypeServices | null,
	node: ESTree.Function | ESTree.ArrowFunctionExpression,
) {
	const { params } = node;
	if (params.length === 0) return;

	const { sourceCode } = context;
	const candidates: Candidate[] = [];
	let isStrict: boolean | null = null;
	for (const variable of sourceCode.getDeclaredVariables(node)) {
		const id = onlyElement(variable.identifiers);
		if (id === null) continue;

		const root = outermostBindingPattern(id);
		const parameter = params.find(
			param => param === root || (param.type === 'AssignmentPattern' && param.left === root),
		);
		if (
			typeof parameter === 'undefined' ||
			(id === root && parameterIdentifier(parameter) === null)
		) {
			continue;
		}

		const result = findCandidate(sourceCode, services, variable, id, {
			type: 'parameter',
			body: node.body ?? null,
		});
		if (result === null) continue;
		if (typeof result === 'string') {
			context.report({ node: id, messageId: result, data: { name: id.name } });
			continue;
		}
		isStrict ??= hasUseStrict(node);
		candidates.push({
			...result,
			variable,
			id,
			binding: parameterBinding(sourceCode, id, isStrict),
		});
	}

	if (candidates.length === 0) return;

	const groups = soleReadGroups(candidates);
	for (const candidate of candidates) {
		if (!isGrouped(groups, candidate)) reportCandidate(context, candidate);
	}

	for (const [property, members] of groups) {
		reportGroup(context, property, members);
	}
}

/**
 * Reports a candidate on its own, suggesting a pattern of every property it reads. A sole `length` read destructures
 * under the binding's name, as in `{ length: trimmedLength }`.
 */
function reportCandidate(context: Context, candidate: Candidate) {
	const { sourceCode } = context;
	const { id, names, binding, projection } = candidate;
	const alias = onlyElement(names) === 'length' ? `${id.name}Length` : null;
	const pattern = alias === null ? `{ ${names.join(', ')} }` : `{ length: ${alias} }`;
	const rewrite =
		projection === null
			? (tupleProjection(sourceCode, candidate) ?? {
					candidate,
					pattern,
					localOf: (name: string) => alias ?? name,
				})
			: projectionRewrite(sourceCode, candidate, projection);
	const fixes =
		binding === 'strictParameter' || rewrite === null
			? null
			: destructuring(sourceCode, [rewrite]);

	context.report({
		node: id,
		messageId: projection === null ? 'destructure' : 'destructureProjection',
		data: { name: id.name },
		suggest:
			fixes === null || rewrite === null
				? null
				: [
						{
							messageId: 'destructureInto',
							data: { name: id.name, pattern: rewrite.pattern },
							fix: () => fixes,
						},
					],
	});
}

/** Project the first slot only when every read takes that slot from a known tuple property. */
function tupleProjection(sourceCode: SourceCode, candidate: Candidate) {
	const { reads, names } = candidate;
	if (!reads.every(({ member }) => member.parent.type === 'MemberExpression')) return null;

	const values = new LocalValues(sourceCode);
	const projected: PropertyRead[] = [];
	for (const read of reads) {
		const { member } = read;
		const slot = member.parent;
		if (
			slot.type !== 'MemberExpression' ||
			slot.object !== member ||
			slot.optional ||
			!slot.computed ||
			slot.property.type !== 'Literal' ||
			slot.property.value !== 0 ||
			!values.isTupleMember(member)
		) {
			return null;
		}

		const wrapper = outermostWrapper(slot);
		if (isCallee(wrapper) || isWriteTarget(wrapper)) return null;
		projected.push({ ...read, member: slot });
	}

	const fields = names.map(name => `${name}: [${name}]`);
	return {
		candidate: { ...candidate, reads: projected },
		pattern: `{ ${fields.join(', ')} }`,
		localOf: (name: string) => name,
	} satisfies Rewrite;
}

/** Reports a group of parameters that each read only `property`, suggesting that each destructure it under its own name. */
function reportGroup(context: Context, property: string, members: readonly Candidate[]) {
	const { sourceCode } = context;
	const [first, ...rest] = members;
	if (typeof first === 'undefined' || rest.length === 0) return;

	const data = { property, names: members.map(({ id }) => id.name).join('`, `') };

	const fixes =
		first.binding === 'strictParameter'
			? null
			: destructuring(
					sourceCode,
					members.map(candidate => ({
						candidate,
						pattern: `{ ${property}: ${candidate.id.name} }`,
						localOf: () => candidate.id.name,
					})),
				);

	context.report({
		node: first.id,
		messageId: 'destructureParameters',
		data,
		suggest:
			fixes === null
				? null
				: [{ messageId: 'destructureParametersInto', data, fix: () => fixes }],
	});
}

/**
 * The property reads of a binding, or `null` when a use takes it whole or destructuring it would not type-check.
 * Without type information, a narrowing read stands for a union that destructuring would not type-check. With it, every
 * read property must exist on every member of the binding's type.
 */
function findCandidate(
	sourceCode: SourceCode,
	services: TypeServices | null,
	{ references, scope: { variableScope } }: Variable,
	id: ESTree.BindingIdentifier,
	site: Site,
): Reads | 'destructureOutput' | 'destructureProjection' | null {
	const reads: PropertyRead[] = [];
	const remaining: Reference[] = [];
	const local = site.type === 'VariableDeclaration';
	const nestedLocal = local && id.parent.type !== 'VariableDeclarator';
	let projection: Projection | null = null;
	for (const reference of references) {
		if (reference.init) continue;
		if (reference.isWrite() || reference.from.variableScope !== variableScope) {
			return null;
		}
		if (site.type === 'loop' && !isWithin(reference.identifier.range, site.body.range)) {
			return null;
		}
		if (local && projection !== null) return null;

		const read = nestedLocal ? null : propertyRead(reference);
		if (read !== null) {
			reads.push(read);
			continue;
		}
		if (local && reads.length > 0) return null;

		const container = projectionSite(site);
		if (container === null) return null;

		const found = earlyProjection(sourceCode, reference.identifier, container, id);
		if (found !== null) projection = found;
		else if (projection === null) return null;
		else remaining.push(reference);
	}

	if (remaining.length > 0) {
		if (projection === null || reads.length > 0) return null;
		if (hasConsecutivePatterns(projection, remaining)) return 'destructureProjection';
		return site.type === 'loop' &&
			remaining.length >= 2 &&
			remaining.every(reference => isProjectedOutput(reference, projection))
			? 'destructureOutput'
			: null;
	}
	if (projection === null) {
		if (reads.length === 0 || outermostBindingPattern(id) !== id) return null;
	} else {
		const bodyRange = projection.declaration.parent.range;
		if (!reads.every(({ member }) => isWithin(member.range, bodyRange))) return null;
	}

	const names: string[] = [];
	let isNarrowing = false;
	for (const { name, isNarrowing: narrowing } of reads) {
		if (!names.includes(name)) names.push(name);
		isNarrowing ||= narrowing;
	}

	if (names.length === 0) return { projection, reads, names };

	const isDestructurable =
		services === null ? !isNarrowing : hasEveryProperty(services, id, names);
	return isDestructurable ? { projection, reads, names } : null;
}

function projectionSite(site: Site) {
	if (site.type === 'VariableDeclaration') return site;
	return site.body?.type === 'BlockStatement' ? site.body : null;
}

/** Whether every property name exists on every member of the type of a binding, or on the type when it is no union. */
function hasEveryProperty(
	services: TypeServices,
	id: ESTree.BindingIdentifier,
	names: readonly string[],
) {
	const type = typeAtLocation(services, id);
	return (
		type !== null &&
		unionMembers(type).every(member =>
			names.every(
				name => typeof services.checker.getPropertyOfType(member, name) !== 'undefined',
			),
		)
	);
}

/**
 * The parameters that read only one property, grouped by that property in parameter order. A group of two or more,
 * such as `(left, right) => left.position - right.position`, is reported together.
 */
function soleReadGroups(candidates: readonly Candidate[]) {
	const groups = new Map<string, Candidate[]>();
	for (const candidate of candidates) {
		if (
			candidate.projection !== null ||
			outermostBindingPattern(candidate.id) !== candidate.id
		) {
			continue;
		}

		const property = onlyElement(candidate.names);
		if (property === null) continue;

		const members = groups.get(property);
		if (typeof members === 'undefined') groups.set(property, [candidate]);
		else members.push(candidate);
	}
	return groups;
}

/** Whether a candidate belongs to a group of two or more parameters (see `soleReadGroups`). */
function isGrouped(groups: ReadonlyMap<string, readonly Candidate[]>, candidate: Candidate) {
	const { names } = candidate;
	const property = onlyElement(names);
	if (property === null) return false;

	const members = groups.get(property);
	return typeof members !== 'undefined' && members.length >= 2 && members.includes(candidate);
}

/** The array or object binding pattern that contains this name, stopping at defaults and rest bindings. */
function outermostBindingPattern(id: ESTree.BindingIdentifier) {
	let binding: ESTree.Node = id;
	while (true) {
		const parent: ESTree.Node = binding.parent;
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only array patterns and object pattern properties wrap a binding.
		switch (parent.type) {
			case 'ArrayPattern':
				binding = parent;
				break;
			case 'Property':
				if (parent.value !== binding || parent.parent.type !== 'ObjectPattern') {
					return binding;
				}
				binding = parent.parent;
				break;
			default:
				return binding;
		}
	}
}

/** How a parameter takes the pattern, by whether its function is strict and whether parentheses enclose it. */
function parameterBinding(sourceCode: SourceCode, id: ESTree.BindingIdentifier, isStrict: boolean) {
	if (isStrict) return 'strictParameter';

	const next = sourceCode.getTokenAfter(id);
	return next?.value === '=>' ? 'bareArrowParameter' : 'parameter';
}

/** The identifier of a parameter that binds one name, with or without a default, or `null` for any other parameter. */
function parameterIdentifier(parameter: ESTree.ParamPattern) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Patterns, rest elements, and parameter properties bind no plain name, so `default` covers them.
	switch (parameter.type) {
		case 'Identifier':
			return parameter.name === 'this' || isOptionalParameter(parameter) ? null : parameter;
		case 'AssignmentPattern':
			return parameter.left.type === 'Identifier' ? parameter.left : null;
		default:
			return null;
	}
}

/**
 * Whether a function body's directive prologue holds `'use strict'`, which forbids a destructured parameter. Only the
 * leading directives are read, because a directive can only open the body.
 */
function hasUseStrict({ body }: ESTree.Function | ESTree.ArrowFunctionExpression) {
	if (body?.type !== 'BlockStatement') return false;

	for (const statement of body.body) {
		if (!('directive' in statement)) return false;
		if (statement.directive === 'use strict') return true;
	}
	return false;
}

/**
 * The static property read that a reference makes, or `null` when the reference takes the value whole: it writes the
 * binding, comes from a nested function, or is anything but the object of a non-optional, non-computed read of a
 * public property that is neither a method callee nor a write target.
 */
function propertyRead({ identifier, from }: Reference) {
	const member = identifier.parent;
	if (
		member.type !== 'MemberExpression' ||
		member.object !== identifier ||
		member.computed ||
		member.optional ||
		member.property.type !== 'Identifier'
	) {
		return null;
	}

	const wrapper = outermostWrapper(member);
	return isCallee(wrapper) || isWriteTarget(wrapper)
		? null
		: {
				member,
				name: member.property.name,
				scope: from,
				isNarrowing: isNarrowingTest(wrapper),
			};
}

/**
 * Whether a member is a test that can narrow its object: an operand of an equality operator or `in`, a `switch`
 * discriminant, or the operand of `typeof`. Expects the outermost wrapper around the member (see `outermostWrapper`).
 */
function isNarrowingTest(child: ESTree.Expression) {
	const { parent } = child;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only a few of the several hundred node types test a value, so `default` covers the rest.
	switch (parent.type) {
		case 'BinaryExpression':
			return isNarrowingOperator(parent.operator);
		case 'SwitchStatement':
			return parent.discriminant === child;
		case 'UnaryExpression':
			return parent.operator === 'typeof';
		default:
			return false;
	}
}

/** Whether a binary operator can narrow its operands: an equality operator or `in`. */
function isNarrowingOperator(operator: ESTree.BinaryOperator) {
	return operator === 'in' || isEquality(operator);
}

/**
 * The edits that destructure each candidate: its name becomes its pattern, and every read becomes the local name of
 * its property. Returns `null` when a shorthand property name is a reserved word, a local name would clash with or
 * shadow another binding or a global that the code reads, or a read holds a comment that the rewrite would drop.
 */
function destructuring(sourceCode: SourceCode, rewrites: readonly Rewrite[]) {
	const fixes: Fix[] = [];
	for (const {
		candidate: { variable, id, binding, reads, names, projection },
		pattern,
		localOf,
	} of rewrites) {
		const scopes = [variable.scope];
		for (const { scope } of reads) if (!scopes.includes(scope)) scopes.push(scope);

		const isSafe = names.every(name => {
			const local = localOf(name);
			return typeof local === 'string'
				? (local !== name || !isReservedWord(name)) &&
						scopes.every(scope => isFree(scope, local, variable)) &&
						projection?.variables.some(bound => bound.name === local) !== true
				: reads.every(
						read =>
							read.name !== name || findVariable(read.scope, local.name) === local,
					);
		});

		const token = sourceCode.getFirstToken(id);
		if (
			!isSafe ||
			token === null ||
			reads.some(({ member }) => dropsComment(sourceCode, { range: member.range, kept: [] }))
		) {
			return null;
		}

		const shorthand = id.parent.type === 'Property' && id.parent.shorthand;
		let text = pattern;
		if (shorthand) text = `${id.name}: ${pattern}`;
		else if (binding === 'bareArrowParameter') text = `(${pattern})`;
		fixes.push({ range: token.range, text });
		if (projection !== null) {
			fixes.push(removeDeclaration(sourceCode.text, projection.declaration));
		}
		for (const { member, name } of reads) {
			const local = localOf(name);
			fixes.push({
				range: member.range,
				text: typeof local === 'string' ? local : local.name,
			});
		}
	}

	return fixes;
}

/**
 * Whether a name is free to bind in place of a variable as seen from a scope: it resolves to that variable or to
 * nothing, and no code in the scope reads a global of that name.
 */
function isFree(scope: Scope, name: string, variable: Variable) {
	const found = findVariable(scope, name);
	return found === null
		? !scope.through.some(({ identifier }) => identifier.name === name)
		: found === variable;
}

function projectionRewrite(sourceCode: SourceCode, candidate: Candidate, projection: Projection) {
	const { variable, names } = candidate;
	const { pattern, variables } = projection;
	const { scope } = variable;

	if (!canMoveProjection(sourceCode, projection)) return null;
	if (candidate.binding === 'local') {
		// Removing the only terminator could join the initializer to the following expression.
		const previous = sourceCode.getTokenBefore(projection.declaration);
		const last = sourceCode.getLastToken(projection.declaration);
		return previous?.value !== ';' && last?.value === ';'
			? null
			: { candidate, pattern: sourceCode.getText(pattern), localOf: (name: string) => name };
	}
	if (candidate.binding !== 'loop') {
		// Keep semicolonless directives separate and avoid exposing a new directive.
		const previous = sourceCode.getTokenBefore(projection.declaration);
		if (previous?.type === 'String') return null;

		const next = sourceCode.getTokenAfter(projection.declaration);
		if (next?.type === 'String') return null;
	}
	if (
		!variables.every(local => {
			const found = findVariable(scope, local.name);
			return (
				(found === null || found === local) &&
				!scope.through.some(({ identifier }) => identifier.name === local.name)
			);
		})
	) {
		return null;
	}

	const locals = new Map<string, Variable>();
	const additions: string[] = [];
	for (const name of names) {
		const local = projectedLocal(projection, name);
		if (local === null) additions.push(name);
		else locals.set(name, local);
	}

	const replacement = extendPattern(sourceCode, pattern, additions);
	return replacement === null
		? null
		: ({
				candidate,
				pattern: replacement,
				localOf: (name: string) => locals.get(name) ?? name,
			} satisfies Rewrite);
}

function removeDeclaration(text: string, { range: [start, end] }: ESTree.VariableDeclaration) {
	const lineStart = text.lastIndexOf('\n', start - 1) + 1;
	const suffix = text.slice(end);
	const spaces = LEADING_HORIZONTAL_WHITESPACE_REGEX.exec(suffix);
	const width = spaces?.[0].length ?? 0;
	const afterSpaces = end + width;
	const nextLine = text.indexOf('\n', afterSpaces);
	const endsLine =
		nextLine === afterSpaces || (text[afterSpaces] === '\r' && nextLine === afterSpaces + 1);
	return (
		endsLine && text.slice(lineStart, start).trim() === ''
			? { range: [lineStart, nextLine + 1], text: '' }
			: { range: [start, afterSpaces], text: '' }
	) satisfies Fix;
}

function extendPattern(
	sourceCode: SourceCode,
	pattern: Projection['pattern'],
	additions: readonly string[],
) {
	const original = sourceCode.getText(pattern);

	if (additions.length === 0) return original;
	if (pattern.type !== 'ObjectPattern') return null;
	if (dropsComment(sourceCode, { range: pattern.range, kept: [] })) return null;

	const close = sourceCode.getLastToken(pattern);
	if (close === null) return null;

	const last = sourceCode.getTokenBefore(close);
	const separator = [',', '{'].some(value => value === last?.value) ? '' : ',';
	return `${original.slice(0, close.range[0] - pattern.range[0]).trimEnd()}${separator} ${additions.join(', ')} }`;
}
