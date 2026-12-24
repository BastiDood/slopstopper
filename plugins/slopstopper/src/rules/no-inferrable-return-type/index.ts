import type { Context, CreateRule, ESTree, Range, SourceCode, Variable } from '@oxlint/plugins';

import { AssertionError, assertDefined } from '#assert.ts';
import { functionLabel, messageLabel } from '#ast/labels.ts';
import { literalKey, propertyName } from '#ast/property-keys.ts';
import { dropsComment, isWithin } from '#ast/ranges.ts';
import { ReturnContracts } from '#ast/return-types.ts';
import { typeAtLocation, type TypeServices, typeServicesOf } from '#type-services.ts';

import { hasUniformPrimitiveResult, usesContextualResult } from './results.ts';

interface FileAnalysis {
	services: TypeServices | null;
	contracts: ReturnContracts;
	overloads: WeakMap<ESTree.ClassBody, Set<string>>;
}

interface Frame {
	node: ESTree.Function | ESTree.ArrowFunctionExpression;
	/**
	 * The key that `this.<key>` uses to reach this function as a method, or `null` when it is not a method or has no return
	 * type annotation, which leaves nothing to report.
	 */
	methodKey: string | null;
	returns: (ESTree.Expression | null)[];
	recursive: boolean;
}

/**
 * Flags candidates for inference by counting value returns. The rule leaves consistency checks to `tsc`.
 * The rule skips these cases:
 * - `never` on a function whose own body has no `return`, so `tsc` verifies that the function cannot complete.
 * - A function with several value returns unless they visibly return the same broad primitive.
 * - A mixed synchronous and promise result that needs an annotation to preserve both completion modes.
 * - A recursive function (by its own name, its variable name, or `this.<method>` through any known key, see `keyOf`),
 *   which `tsc` cannot infer.
 * - A type predicate or `asserts` signature, which `no-type-predicates` reports instead.
 *
 * The rule offers a suggestion, not an autofix, because removing the annotation can change the inferred public type.
 */
export const NO_INFERRABLE_RETURN_TYPE = {
	meta: {
		type: 'suggestion',
		docs: {
			description:
				'Flag potentially redundant return types when the body makes the result clear.',
		},
		hasSuggestions: true,
		messages: {
			inferrable:
				'Prefer inferring the return type of {{function}}. Keep `{{annotation}}` only when it enforces a contract or preserves the intended public declaration.',
			removeAnnotation: 'Remove the return type annotation.',
		},
		schema: [],
	},
	create(context, contracts = new ReturnContracts(context.sourceCode)) {
		const { sourceCode } = context;
		const services = typeServicesOf(sourceCode);
		const frames: Frame[] = [];
		const file = {
			services,
			contracts,
			overloads: new WeakMap<ESTree.ClassBody, Set<string>>(),
		};

		return {
			FunctionDeclaration: node => enter(frames, services, node),
			FunctionExpression: node => enter(frames, services, node),
			ArrowFunctionExpression: node => enter(frames, services, node),
			'FunctionDeclaration:exit': () => exit(context, frames, file),
			'FunctionExpression:exit': () => exit(context, frames, file),
			'ArrowFunctionExpression:exit': () => exit(context, frames, file),
			ReturnStatement({ argument }) {
				const frame = frames.at(-1);
				if (typeof frame !== 'undefined') frame.returns.push(argument);
			},
			MemberExpression({ object, property, computed }) {
				if (object.type !== 'ThisExpression' || frames.length === 0) return;

				const key = keyOf(services, property, computed);
				if (key !== null) markRecursiveMethods(frames, key);
			},
		};
	},
} satisfies CreateRule;

function enter(
	frames: Frame[],
	services: TypeServices | null,
	node: ESTree.Function | ESTree.ArrowFunctionExpression,
) {
	const { body } = node;
	frames.push({
		node,
		methodKey:
			node.returnType === null || typeof node.returnType === 'undefined'
				? null
				: methodKeyOf(services, node),
		returns: body === null || body.type === 'BlockStatement' ? [] : [body],
		recursive: false,
	});
}

/** Closes the innermost frame and offers removal only when the edit preserves comments. */
function exit(context: Context, frames: Frame[], file: FileAnalysis) {
	const { sourceCode } = context;
	const frame = assertDefined(frames.pop());
	const returnType = inferrableReturnType(sourceCode, frame, file);
	if (returnType === null) return;

	const before = sourceCode.getTokenBefore(returnType);
	if (before === null) throw new AssertionError('a parameter list precedes the return type');

	const range: Range = [before.range[1], returnType.range[1]];
	context.report({
		node: returnType,
		messageId: 'inferrable',
		data: {
			annotation: messageLabel(sourceCode.getText(returnType)),
			function: functionLabel(frame.node),
		},
		suggest: dropsComment(sourceCode, { range, kept: [] })
			? []
			: [
					{
						messageId: 'removeAnnotation',
						fix(fixer) {
							return fixer.removeRange(range);
						},
					},
				],
	});
}

/** The annotation to review for removal, if any. Otherwise returns `null`. */
function inferrableReturnType(
	sourceCode: SourceCode,
	{ node, returns, recursive, methodKey }: Frame,
	file: FileAnalysis,
) {
	const { returnType, body } = node;
	if (body === null || returnType === null || typeof returnType === 'undefined') return null;
	if (
		recursive ||
		isSelfReferencing(sourceCode, node, body) ||
		hasOverloads(sourceCode, file, node, methodKey)
	) {
		return null;
	}

	const { result, literal, unknown, promise, synchronous, widened } = file.contracts.get(
		returnType.typeAnnotation,
	);
	if (widened || unknown || literal || (!node.async && promise && synchronous)) return null;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Other types are reviewed from the returned expressions.
	switch (result.type.type) {
		case 'TSTypePredicate':
			return null;
		case 'TSNeverKeyword':
			if (returns.length === 0) return null;
			break;
		default:
			break;
	}

	let count = 0;
	for (const value of returns) {
		if (value === null) continue;
		if (usesContextualResult(value)) return null;
		++count;
	}
	return count > 1 && !hasUniformPrimitiveResult(sourceCode, node, result, returns)
		? null
		: returnType;
}

/** Whether a declaration or method is the implementation of a written overload. */
function hasOverloads(
	sourceCode: SourceCode,
	{ services, overloads }: FileAnalysis,
	node: ESTree.Function | ESTree.ArrowFunctionExpression,
	key: string | null,
) {
	if (node.type === 'FunctionDeclaration' && node.id !== null) {
		return (
			bindingOf(sourceCode, node, node.id)?.defs.some(
				({ node }) => node.type === 'TSDeclareFunction',
			) === true
		);
	}

	const { parent } = node;
	if (parent.type !== 'MethodDefinition' || parent.parent.type !== 'ClassBody') return false;

	if (key === null) return false;

	const body = parent.parent;
	let keys = overloads.get(body);
	if (typeof keys === 'undefined') {
		keys = new Set<string>();
		for (const member of body.body) {
			if (
				member.type !== 'MethodDefinition' ||
				member.value.type !== 'TSEmptyBodyFunctionExpression'
			) {
				continue;
			}

			const name = keyOf(services, member.key, member.computed);
			if (name !== null) keys.add(overloadKey(member, name));
		}
		overloads.set(body, keys);
	}
	return keys.has(overloadKey(parent, key));
}

function overloadKey({ static: isStatic }: ESTree.MethodDefinition, name: string) {
	return isStatic ? `static:${name}` : `instance:${name}`;
}

/** The key under which a function is reachable as `this.<key>`, when it is a class or object member. */
function methodKeyOf(
	services: TypeServices | null,
	{ parent }: ESTree.Function | ESTree.ArrowFunctionExpression,
) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only a few of the several hundred node types matter, so `default` covers the rest.
	switch (parent.type) {
		case 'MethodDefinition':
		case 'Property':
		case 'PropertyDefinition':
			// A function that is the computed key instead of the value has no key of its own, so `keyOf` returns `null`.
			return keyOf(services, parent.key, parent.computed);
		default:
			return null;
	}
}

/**
 * The known name of a property key: its static key or, with type information, the value of a computed key whose type
 * is one string or number literal. Returns `null` for any other dynamic key.
 */
function keyOf(services: TypeServices | null, key: ESTree.PropertyKey, computed: boolean) {
	const staticKey = staticKeyOf(key, computed);
	if (staticKey !== null || !computed || services === null) return staticKey;

	const type = typeAtLocation(services, key);
	const name = literalKey(type?.value);
	return name === null ? null : `.${name}`;
}

/**
 * The statically known name of a property key, or `null` for a dynamic key. Names, string literals, and number literals
 * map to the same `.`-prefixed key whether computed or not (`m`, `'m'`, `['m']`, and `1`, `'1'`, `[1]`), and private
 * names map to a `#`-prefixed key.
 */
function staticKeyOf(key: ESTree.PropertyKey, computed: boolean) {
	if (key.type === 'PrivateIdentifier') return `#${key.name}`;

	const name = propertyName(key, computed);
	return name === null ? null : `.${name}`;
}

/**
 * Marks every open method frame under `key` as recursive, walking outward from the innermost frame through arrow
 * functions only, because any other function rebinds `this`.
 */
function markRecursiveMethods(frames: readonly Frame[], key: string) {
	for (let index = frames.length - 1; index >= 0; --index) {
		const frame = assertDefined(frames[index]);
		if (frame.methodKey === key) frame.recursive = true;
		if (frame.node.type !== 'ArrowFunctionExpression') return;
	}
}

/** Whether the body references the function through its own name or the variable it initializes. */
function isSelfReferencing(
	sourceCode: SourceCode,
	node: ESTree.Function | ESTree.ArrowFunctionExpression,
	{ range }: ESTree.Node,
) {
	if (node.id !== null && isReferencedWithin(bindingOf(sourceCode, node, node.id), range)) {
		return true;
	}

	const { parent } = node;
	return (
		parent.type === 'VariableDeclarator' &&
		parent.init === node &&
		parent.id.type === 'Identifier' &&
		isReferencedWithin(bindingOf(sourceCode, parent, parent.id), range)
	);
}

/** The variable that `declarator` binds through `id`. */
function bindingOf(sourceCode: SourceCode, declarator: ESTree.Node, id: ESTree.BindingIdentifier) {
	return sourceCode
		.getDeclaredVariables(declarator)
		.find(({ identifiers }) => identifiers.includes(id));
}

function isReferencedWithin(variable: Variable | undefined, range: Range) {
	return (
		variable?.references.some(({ identifier }) => isWithin(identifier.range, range)) === true
	);
}
