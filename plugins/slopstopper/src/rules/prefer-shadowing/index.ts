import {
	type Context,
	defineRule,
	type ESTree,
	type Fix,
	type Range,
	type Scope,
	type SourceCode,
	type Variable,
} from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { declaresValue, isExportedVariable, isConstOrLet } from '#ast/bindings.ts';
import { unwrap } from '#ast/discriminant.ts';
import { outermostUse } from '#ast/members.ts';
import { BINDABLE_NAME_REGEX, isReservedWord } from '#ast/names.ts';
import { propertyName } from '#ast/property-keys.ts';
import { dropsComment, isWithin } from '#ast/ranges.ts';

const SUFFIX_REGEX = /(?:_?\d+|_+|Inner|Local)$/u;
const PREFIX_REGEX = /^(?:inner|local|shadow)(?=[A-Z])/u;

export const PREFER_SHADOWING = defineRule({
	meta: {
		type: 'suggestion',
		fixable: 'code',
		hasSuggestions: true,
		docs: {
			description:
				'Prefer shadowing an unused enclosing name over disambiguating a local binding.',
		},
		messages: {
			shadow: 'Use `{{target}}` instead of `{{name}}`. The enclosing `{{target}}` is not needed in this scope.',
			rename: 'Rename `{{name}}` to `{{target}}`. Suppress this diagnostic if the distinction or an inferred function or class name matters.',
		},
		schema: [],
	},
	create(context) {
		const dynamic = new Set<Scope>();
		return {
			WithStatement: exclude,
			CallExpression(node) {
				if (node.callee.type === 'Super') return;

				const callee = unwrap(node.callee);
				if (callee.type === 'Identifier' && callee.name === 'eval') exclude(node);
			},
			'Program:exit'() {
				const planned = new Map<Variable, string>();
				for (const scope of context.sourceCode.scopeManager.scopes) {
					if (scope.upper === null || scope.type === 'module' || dynamic.has(scope)) {
						continue;
					}
					checkScope(context, scope, planned);
				}
			},
		};
		function exclude(node: ESTree.Node) {
			for (
				let scope: Scope | null = context.sourceCode.getScope(node);
				scope !== null && !dynamic.has(scope);
				scope = scope.upper
			) {
				dynamic.add(scope);
			}
		}
	},
});

/** Group competing aliases before issuing edits. Two independent fixes must never introduce duplicate declarations. */
function checkScope(
	context: Context,
	{ variables, through, upper }: Scope,
	planned: Map<Variable, string>,
) {
	const candidates = new Map<string, Candidate[]>();
	for (const variable of variables) {
		const candidate = candidateOf(variable);
		if (candidate === null) continue;

		const { target } = candidate;
		const group = candidates.get(target);
		if (typeof group === 'undefined') candidates.set(target, [candidate]);
		else group.push(candidate);
	}

	if (candidates.size === 0) return;
	if (upper?.type === 'catch') {
		for (const variable of upper.variables) {
			const target = planned.get(variable);
			if (typeof target === 'string') candidates.delete(target);
		}
	}
	// A through reference would start resolving locally, even before the declaration or inside a closure.
	// Enclosing scopes are visited first. A pending outer fix can introduce a new through reference.
	for (const { identifier, resolved } of through) {
		candidates.delete(identifier.name);
		if (resolved === null) continue;

		const pending = planned.get(resolved);
		if (typeof pending === 'string') candidates.delete(pending);
	}

	for (const group of candidates.values()) {
		for (const candidate of group) {
			const { id, variable, target } = candidate;
			const data = { name: variable.name, target };
			const diagnostic = { node: id, messageId: 'shadow', data } as const;
			const edit = group.length === 1 ? planEdit(context.sourceCode, candidate) : null;
			if (edit === null) {
				context.report(diagnostic);
			} else if (edit.suggest) {
				context.report({
					...diagnostic,
					suggest: [{ messageId: 'rename', data, fix: edit.fix }],
				});
			} else {
				planned.set(variable, target);
				context.report({ ...diagnostic, fix: edit.fix });
			}
		}
	}
}

function candidateOf(variable: Variable): Candidate | null {
	const { name, scope } = variable;
	const definition = onlyElement(variable.defs);
	const id = onlyElement(variable.identifiers);
	if (id === null || definition === null || name.startsWith('_') || scope.upper === null) {
		return null;
	}
	switch (definition.type) {
		case 'Variable':
			if (
				definition.parent?.type !== 'VariableDeclaration' ||
				!isConstOrLet(definition.parent.kind)
			) {
				return null;
			}
			break;
		case 'CatchClause':
		case 'Parameter':
			break;
		case 'FunctionName':
		case 'ClassName':
		case 'ImportBinding':
		case 'ImplicitGlobalVariable':
			return null;
	}

	const { parent } = id.parent.type === 'AssignmentPattern' ? id.parent : id;
	if (parent.type === 'TSParameterProperty') return null;

	const inferred = originalName(name);
	let target: string | null;
	const property = parent.type === 'Property' ? parent : null;
	if (property === null) {
		target = inferred;
		if (inferred !== name && !declaresValue(scope.upper, inferred)) {
			target = inferred.replace(SUFFIX_REGEX, '');
		}
	} else {
		target = propertyName(property.key, property.computed);
	}
	if (
		target === null ||
		target === name ||
		!BINDABLE_NAME_REGEX.test(target) ||
		isReservedWord(target) ||
		isRestricted(target) ||
		conflicts(scope, target) ||
		isExportedVariable(variable) ||
		!declaresValue(scope.upper, target)
	) {
		return null;
	}
	// A nested declaration must not intercept any reference to the alias.
	for (const { from } of variable.references) {
		for (let current: Scope | null = from; current !== scope; current = current.upper) {
			if (current === null || current.type === 'with' || current.set.has(target)) return null;
		}
	}
	return {
		variable,
		id,
		start: property?.range[0] ?? id.range[0],
		target,
		automatic: property !== null && inferred === target,
	};
}

/** Catch parameters and their bodies have distinct scopes but share declaration restrictions.
 * A var declared inside a block belongs to its surrounding function and still conflicts with a lexical declaration. */
function conflicts(scope: Scope, target: string) {
	return (
		scope.set.has(target) ||
		(scope.upper?.type === 'catch' && scope.upper.set.has(target)) ||
		(scope.block.type === 'CatchClause' &&
			scope.childScopes.some(
				({ block, set }) => block.type === 'BlockStatement' && set.has(target),
			)) ||
		scope.variableScope.set
			.get(target)
			?.identifiers.some(({ range }) => isWithin(range, scope.block.range)) === true
	);
}

function planEdit(
	sourceCode: SourceCode,
	{ variable: { name, references, scope }, id, start, automatic, target }: Candidate,
) {
	const token = sourceCode.getFirstToken(id);
	if (token === null) return null;

	const range: Range = [start, token.range[1]];
	if (dropsComment(sourceCode, { range, kept: [] })) return null;

	// The scope manager does not include references in JSDoc tags.
	for (const comment of sourceCode.getCommentsInside(scope.block)) {
		if (
			comment.type === 'Block' &&
			comment.value.startsWith('*') &&
			comment.value.includes('@') &&
			(comment.value.includes(name) || comment.value.includes(target))
		) {
			return null;
		}
	}

	const fixes: Fix[] = [{ range, text: target }];
	const seen = new Set<number>([id.range[0]]);
	let suggest = !automatic || hasAnonymousDefault(id);
	for (const { identifier } of references) {
		const { range, parent } = identifier;
		if (seen.has(range[0])) continue;
		seen.add(range[0]);
		if (
			sourceCode.getText(identifier) !== name ||
			parent.type.startsWith('Svelte') ||
			(parent.type.startsWith('JSX') && parent.type !== 'JSXExpressionContainer')
		) {
			return null;
		}

		const owner =
			parent.type === 'AssignmentPattern' && parent.left === identifier
				? parent.parent
				: parent;
		const shorthand =
			owner.type === 'Property' &&
			owner.shorthand &&
			(owner.value === identifier || owner.value === parent);
		if (shorthand && name === '__proto__') return null;
		if (
			parent.type === 'ForOfStatement' &&
			parent.left === identifier &&
			target === 'async' &&
			!parent.await
		) {
			return null;
		}
		if (hasAnonymousDefault(outermostUse(identifier))) suggest = true;
		fixes.push({ range, text: shorthand ? `${name}: ${target}` : target });
	}

	return { suggest, fix: () => fixes };
}

function isRestricted(name: string) {
	switch (name) {
		case 'undefined':
		case 'NaN':
		case 'Infinity':
			return true;
		default:
			return false;
	}
}

function originalName(name: string) {
	const base = name.replace(PREFIX_REGEX, '');
	return base === name
		? name.replace(SUFFIX_REGEX, '')
		: base.charAt(0).toLowerCase() + base.slice(1);
}

/** A default or assignment can give an anonymous function or class the binding's name. */
function hasAnonymousDefault({ parent }: ESTree.Node) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only assignments infer names here.
	switch (parent?.type) {
		case 'AssignmentPattern':
		case 'AssignmentExpression':
			break;
		default:
			return false;
	}

	const right = unwrap(parent.right);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only anonymous functions and classes infer a name.
	switch (right.type) {
		case 'ArrowFunctionExpression':
			return true;
		case 'FunctionExpression':
		case 'ClassExpression':
			return right.id === null;
		default:
			return false;
	}
}

interface Candidate {
	variable: Variable;
	id: ESTree.BindingIdentifier;
	start: number;
	automatic: boolean;
	target: string;
}
