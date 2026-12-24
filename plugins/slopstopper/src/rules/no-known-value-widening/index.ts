import type { Context, CreateRule, ESTree, SourceCode, Variable } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { AssertionError } from '#assert.ts';
import {
	bindingAnnotation,
	firstConstInitializer,
	identifierAnnotation,
	onlyDefinition,
	unvisitedVariable,
} from '#ast/bindings.ts';
import { isUnsafeValue } from '#ast/dictionary-types.ts';
import { unwrap } from '#ast/discriminant.ts';
import { enclosingFunction, functionOf } from '#ast/functions.ts';
import { isKnownBeforeErasure, isKnownValue, writtenValueType } from '#ast/known-values.ts';
import { functionLabel, keyName, messageLabel } from '#ast/labels.ts';
import { isEmptyLiteral, isEmptyObject, isNullLiteral } from '#ast/literals.ts';
import { outermostWrapper } from '#ast/members.ts';
import { ReturnContracts } from '#ast/return-types.ts';
import { written } from '#ast/type-aliases.ts';
import { type TypeServices, typeServicesOf } from '#type-services.ts';

import { erasesGenericMember } from './generic-erasure.ts';
import { wideningTarget, type WideningTarget } from './widening-targets.ts';

/** A value that flows into an annotated destination, and the destination that the message names (see `subjectLabel`). */
interface Flow {
	value: ESTree.Expression;
	subject: Subject;
}

interface BindingFlow extends Flow {
	messageId: 'annotation' | 'assignment';
}
interface ReturnFlow extends Flow {
	messageId: 'returnValue';
	classification: WideningTarget | null;
}

/** A destination of a flow: an annotated binding, a class property, or a function with a return type. */
type Subject =
	| ESTree.BindingIdentifier
	| ESTree.PropertyDefinition
	| ESTree.AccessorProperty
	| ESTree.Function
	| ESTree.ArrowFunctionExpression;

/** The parameter that a type guard narrows: its position and the identifier that it binds. */
interface NarrowedParameter {
	index: number;
	binding: ESTree.BindingIdentifier;
}

/**
 * Reports a value whose type the code already knows, such as an object literal or a `const` bound to one, that flows
 * into an explicit type that discards it (see `wideningTarget`): a variable, property, or return type annotation, an
 * assignment to an annotated variable, or a type assertion. An empty object literal may start an open dictionary. Also
 * reports such a value passed to the `unknown` parameter of a same-file type guard, which only re-checks it.
 */
export const NO_KNOWN_VALUE_WIDENING = {
	meta: {
		type: 'suggestion',
		hasSuggestions: true,
		docs: {
			description:
				'Disallow explicit types that discard the known type of a value, such as `unknown`, `object`, anonymous object types, and open dictionaries.',
		},
		messages: {
			annotation:
				'The annotation `{{type}}` on {{subject}} discards the known type of `{{value}}`. To keep that exact type, remove the annotation and append `satisfies {{type}}` to the value. If later code assigns more members to {{subject}}, as in `if (c) o.b = 2;`, annotate it with a named interface instead.',
			assignment:
				'The annotation `{{type}}` on {{subject}} discards the known type of the assigned `{{value}}`. Declare {{subject}} where it gets this value, without the annotation, or annotate it with a named interface.',
			returnValue:
				'The return type `{{type}}` of {{subject}} discards the known type of `{{value}}`. Remove the return type so that TypeScript infers it, or declare a named interface for it.',
			erasedType:
				'The annotation `{{type}}` on {{subject}} erases type information from `{{value}}`. Preserve the known type or validate untrusted data where it enters.',
			erasedAssertion:
				'The assertion to `{{type}}` erases type information from `{{value}}`. Remove it to preserve the known type.',
			assertion:
				'The assertion to `{{type}}` discards the known type of `{{value}}`. Write `satisfies {{type}}` instead, which checks the value and keeps its type.',
			replaceWithSatisfies:
				'Replace `as` with `satisfies`. If later code needs the asserted type, suppress the diagnostic instead.',
			guardArgument:
				'`{{value}}` already has a known type, which the `unknown` parameter `{{parameter}}` of the type guard {{subject}} discards. Use the known type of `{{value}}` directly instead of calling {{subject}}.',
		},
		schema: [],
	},
	create(context, contracts = new ReturnContracts(context.sourceCode)) {
		const { sourceCode } = context;
		const services = typeServicesOf(sourceCode);
		/** The names that functions with a type predicate go by, so that only calls of these names can call a guard. */
		const guardNames = new Set<string>();
		/** The calls whose callee is a name, which wait until `guardNames` holds every guard of the file. */
		const namedCalls: ESTree.CallExpression[] = [];
		const targets = new WeakMap<ESTree.TSType, WideningTarget | null>();

		return {
			VariableDeclarator({ id, init }) {
				if (
					init === null ||
					id.type !== 'Identifier' ||
					id.typeAnnotation === null ||
					typeof id.typeAnnotation === 'undefined'
				) {
					return;
				}
				checkAnnotated(context, services, id.typeAnnotation, {
					messageId: 'annotation',
					value: init,
					subject: id,
				});
			},
			PropertyDefinition: node => checkProperty(context, services, node),
			AccessorProperty: node => checkProperty(context, services, node),
			AssignmentExpression({ operator, left, right }) {
				if (operator !== '=' || left.type !== 'Identifier') return;

				const definition = onlyDefinition(sourceCode, left);
				if (definition === null) return;

				const { node: declarator } = definition;
				if (
					declarator.type !== 'VariableDeclarator' ||
					declarator.id.type !== 'Identifier' ||
					declarator.id.typeAnnotation === null ||
					typeof declarator.id.typeAnnotation === 'undefined'
				) {
					return;
				}
				checkAnnotated(context, services, declarator.id.typeAnnotation, {
					messageId: 'assignment',
					value: right,
					subject: declarator.id,
				});
			},
			ReturnStatement(node) {
				const { argument } = node;
				if (argument === null) return;

				const owner = enclosingFunction(node);
				if (typeof owner?.returnType === 'undefined' || owner.returnType === null) return;
				checkReturn(owner.returnType, owner, argument);
			},
			ArrowFunctionExpression(node) {
				const { body, returnType } = node;
				if (
					body.type === 'BlockStatement' ||
					returnType === null ||
					typeof returnType === 'undefined'
				) {
					return;
				}
				checkReturn(returnType, node, body);
			},
			TSAsExpression: node => checkAssertion(context, services, node),
			TSTypeAssertion: node => checkAssertion(context, services, node),
			TSTypePredicate(node) {
				addGuardNames(guardNames, node);
			},
			CallExpression(node) {
				if (node.arguments.length === 0) return;

				const callee = unwrap(node.callee);
				if (callee.type === 'Identifier') namedCalls.push(node);
				else checkGuardCall(context, node);
			},
			'Program:exit'() {
				if (guardNames.size === 0) return;
				for (const call of namedCalls) {
					const callee = unwrap(call.callee);
					if (callee.type === 'Identifier' && guardNames.has(callee.name)) {
						checkGuardCall(context, call);
					}
				}
			},
		};

		function checkReturn(
			annotation: ESTree.TSTypeAnnotation,
			subject: Subject,
			value: ESTree.Expression,
		) {
			const { typeAnnotation: target } = annotation;
			const contract = contracts.get(target);
			// Returns of `unknown` have their own diagnostic. A remaining union cannot erase a generic interface.
			if (contract.unknown || contract.result.type.type === 'TSUnionType') return;

			let classification = targets.get(target);
			if (typeof classification === 'undefined') {
				classification = wideningTarget(sourceCode, target);
				targets.set(target, classification);
			}
			if (
				checkAnnotated(context, services, annotation, {
					messageId: 'returnValue',
					subject,
					value,
					classification,
				})
			) {
				contract.widened = true;
			}
		}
	},
} satisfies CreateRule;

function checkProperty(
	context: Context,
	services: TypeServices | null,
	node: ESTree.PropertyDefinition | ESTree.AccessorProperty,
) {
	const { value, typeAnnotation } = node;
	if (value === null || typeAnnotation === null || typeof typeAnnotation === 'undefined') return;
	checkAnnotated(context, services, typeAnnotation, {
		messageId: 'annotation',
		value,
		subject: node,
	});
}

/** Reports a flow into an annotated destination when the annotation discards the known type of the value. */
function checkAnnotated(
	context: Context,
	services: TypeServices | null,
	annotation: ESTree.TSTypeAnnotation,
	flow: BindingFlow | ReturnFlow,
) {
	const { sourceCode } = context;
	const { messageId, value, subject } = flow;
	const { typeAnnotation: target } = annotation;

	const classification =
		flow.messageId === 'returnValue' ? flow.classification : wideningTarget(sourceCode, target);
	const widening = widensKnownValue(sourceCode, services, target, value, classification);
	if (widening === null) return false;

	const diagnostic =
		widening === 'erasure'
			? { node: target, messageId: 'erasedType' }
			: { node: value, messageId };
	context.report({
		...diagnostic,
		data: {
			type: messageLabel(sourceCode.getText(target)),
			value: messageLabel(sourceCode.getText(value)),
			subject: subjectLabel(sourceCode, subject),
		},
	});
	return true;
}

/** How a message names the destination of a flow: a binding or property by its name, a function by `functionLabel`. */
function subjectLabel(sourceCode: SourceCode, subject: Subject) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Every other subject is a function, which `default` covers.
	switch (subject.type) {
		case 'Identifier':
			return `\`${subject.name}\``;
		case 'PropertyDefinition':
		case 'AccessorProperty': {
			const { key, computed } = subject;
			return `\`${messageLabel(keyName(key, computed) ?? sourceCode.getText(key))}\``;
		}
		default:
			return functionLabel(subject);
	}
}

/**
 * Reports a type assertion that discards the known type of its value, with a suggestion to replace `as` with
 * `satisfies`. Only the outermost of chained assertions counts, so that `x as unknown as T` reports at most once. An
 * empty literal is left to `no-untyped-empty-initializer`, because `satisfies` would keep its empty type.
 */
function checkAssertion(
	context: Context,
	services: TypeServices | null,
	node: ESTree.TSAsExpression | ESTree.TSTypeAssertion,
) {
	const { sourceCode } = context;
	const { expression, typeAnnotation, parent } = node;
	const value = unwrap(expression);
	if (isAssertion(parent) || isEmptyLiteral(value) || isNullLiteral(value)) return;

	const widening = widensKnownValue(sourceCode, services, typeAnnotation, expression);
	if (widening === null) return;

	const data = {
		type: messageLabel(sourceCode.getText(typeAnnotation)),
		value: messageLabel(sourceCode.getText(expression)),
	};

	if (widening === 'erasure') {
		context.report({ node: typeAnnotation, messageId: 'erasedAssertion', data });
		return;
	}

	if (node.type === 'TSTypeAssertion') {
		context.report({ node, messageId: 'assertion', data });
		return;
	}

	const keyword = sourceCode.getFirstTokenBetween(
		expression,
		typeAnnotation,
		token => token.value === 'as',
	);
	if (keyword === null) {
		throw new AssertionError('the `as` keyword separates a value from its type');
	}
	context.report({
		node,
		messageId: 'assertion',
		data,
		suggest: [
			{
				messageId: 'replaceWithSatisfies',
				fix: fixer => fixer.replaceText(keyword, 'satisfies'),
			},
		],
	});
}

function isAssertion({ type }: ESTree.Node) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only the two assertion node types matter, so `default` covers the rest.
	switch (type) {
		case 'TSAsExpression':
		case 'TSTypeAssertion':
			return true;
		default:
			return false;
	}
}

/** The kind of widening proved by the target and its source value, if any. */
function widensKnownValue(
	sourceCode: SourceCode,
	services: TypeServices | null,
	target: ESTree.TSType,
	value: ESTree.Expression,
	widening = wideningTarget(sourceCode, target),
) {
	const node = unwrap(value);

	if (widening === 'unknown') {
		return isKnownBeforeErasure(sourceCode, services, value) ? 'erasure' : null;
	}
	if (widening !== null) {
		if (widening === 'open dictionary' && isEmptyObject(node)) return null;
		return hasKnownType(sourceCode, [], node) ? widening : null;
	}
	if (target.type !== 'TSTypeReference') return null;

	const annotation = writtenValueType(sourceCode, value);
	return annotation !== null && erasesGenericMember(sourceCode, annotation, target)
		? 'erasure'
		: null;
}

/**
 * Whether a value has a type that the code spells out (see `isKnownValue`), directly or through `const` bindings.
 * `visited` holds the bindings already followed, so that a cycle of bindings ends.
 */
function hasKnownType(
	sourceCode: SourceCode,
	visited: Variable[],
	expression: ESTree.Expression,
): boolean {
	const node = unwrap(expression);
	if (isKnownValue(node)) return true;
	if (node.type !== 'Identifier') return false;

	const variable = unvisitedVariable(sourceCode, visited, node);
	if (variable === null) return false;

	const init = firstConstInitializer(variable);
	return init !== null && hasKnownType(sourceCode, visited, init);
}

/**
 * Adds the names that the function of a type predicate goes by: its own name, and the name of a variable that it
 * initializes through wrappers (see `unwrap`). These are the names through which `calledFunction` can reach it.
 */
function addGuardNames(guardNames: Set<string>, { parent }: ESTree.TSTypePredicate) {
	const owner = parent.parent;
	if (owner === null) return;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only functions can be called as guards, so `default` covers function types and signatures.
	switch (owner.type) {
		case 'FunctionDeclaration':
		case 'TSDeclareFunction':
			if (owner.id !== null) guardNames.add(owner.id.name);
			break;
		case 'FunctionExpression':
		case 'ArrowFunctionExpression': {
			if (owner.id !== null) guardNames.add(owner.id.name);

			const { parent } = outermostWrapper(owner);
			if (parent.type === 'VariableDeclarator' && parent.id.type === 'Identifier') {
				guardNames.add(parent.id.name);
			}
			break;
		}
		default:
	}
}

/**
 * Reports an argument with a known type (see `hasKnownArgumentType`) that a call passes to the `unknown` parameter
 * that a same-file type guard narrows, as in `isString('text')` with `function isString(value: unknown): value is string`.
 */
function checkGuardCall(context: Context, { callee, arguments: args }: ESTree.CallExpression) {
	const { sourceCode } = context;
	const guard = calledFunction(sourceCode, callee);
	if (guard === null) return;

	const narrowed = narrowedParameter(guard);
	if (narrowed === null) return;

	const { index, binding } = narrowed;
	const argument = args[index];
	if (typeof argument === 'undefined' || argument.type === 'SpreadElement') return;

	const annotation = identifierAnnotation(binding);
	if (annotation === null || !containsUnknown(annotation.typeAnnotation)) return;
	if (!hasKnownArgumentType(sourceCode, [], argument)) return;

	context.report({
		node: argument,
		messageId: 'guardArgument',
		data: {
			value: messageLabel(sourceCode.getText(argument)),
			parameter: binding.name,
			subject: functionLabel(guard),
		},
	});
}

/** The parameter that a function's type predicate narrows, or `null` when it declares no type predicate. */
function narrowedParameter({
	params,
	returnType,
}: ESTree.ArrowFunctionExpression | ESTree.Function) {
	const predicate = returnType?.typeAnnotation;
	if (predicate?.type !== 'TSTypePredicate' || predicate.parameterName.type !== 'Identifier') {
		return null;
	}

	const { name } = predicate.parameterName;
	for (const [index, parameter] of params.entries()) {
		const binding = parameterBinding(parameter);
		if (binding?.name === name) return { index, binding } satisfies NarrowedParameter;
	}
	return null;
}

/** The identifier that a parameter binds, through a default value, a rest element, or a parameter property, or `null` for a destructuring parameter. */
function parameterBinding(
	parameter: ESTree.ParamPattern | ESTree.BindingPattern,
): ESTree.BindingIdentifier | null {
	switch (parameter.type) {
		case 'Identifier':
			return parameter;
		case 'AssignmentPattern':
			return parameterBinding(parameter.left);
		case 'RestElement':
			return parameterBinding(parameter.argument);
		case 'TSParameterProperty':
			return parameterBinding(parameter.parameter);
		case 'ObjectPattern':
		case 'ArrayPattern':
			return null;
	}
}

/** Whether a type is `unknown` or a union that holds `unknown`. */
function containsUnknown(type: ESTree.TSType): boolean {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only direct unknown types and unions qualify.
	switch (type.type) {
		case 'TSUnknownKeyword':
			return true;
		case 'TSUnionType':
			return type.types.some(containsUnknown);
		default:
			return false;
	}
}

/**
 * Whether an argument has a type that gives evidence beyond `unknown`: a known value (see `isKnownValue`), an assertion
 * to an informative type (one that is not unsafe, see `isUnsafeValue`), a call of a same-file function with an
 * informative return type, or a binding with an informative annotation or a `const` initializer with a known type. `visited` holds the bindings
 * already followed, so that a cycle of bindings ends. The only wrapper (see `unwrap`) that reaches the known value check
 * is an optional chain, which holds a call or a member access and so never a known value.
 */
function hasKnownArgumentType(
	sourceCode: SourceCode,
	visited: Variable[],
	expression: ESTree.Expression,
): boolean {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- The other expressions count only as known values, which `default` checks.
	switch (expression.type) {
		case 'TSNonNullExpression':
		case 'TSSatisfiesExpression':
			return hasKnownArgumentType(sourceCode, visited, expression.expression);
		case 'TSAsExpression':
		case 'TSTypeAssertion':
			return !isUnsafeValue(sourceCode, written(expression.typeAnnotation));
		case 'CallExpression': {
			const called = calledFunction(sourceCode, expression.callee);
			if (called === null) return false;

			const { returnType } = called;
			return (
				returnType !== null &&
				typeof returnType !== 'undefined' &&
				!isUnsafeValue(sourceCode, written(returnType.typeAnnotation))
			);
		}
		case 'Identifier':
			return hasKnownBindingType(sourceCode, visited, expression);
		default:
			return isKnownValue(expression);
	}
}

/** Whether a binding has an informative annotation, or no annotation and a `const` initializer with a known type. */
function hasKnownBindingType(
	sourceCode: SourceCode,
	visited: Variable[],
	identifier: ESTree.IdentifierReference,
) {
	const variable = unvisitedVariable(sourceCode, visited, identifier);
	if (variable === null) return false;

	const definition = onlyElement(variable.defs);
	const annotation = definition === null ? null : bindingAnnotation(definition);
	if (annotation !== null) return !isUnsafeValue(sourceCode, written(annotation.typeAnnotation));

	const init = firstConstInitializer(variable);
	return init !== null && hasKnownArgumentType(sourceCode, visited, init);
}

/**
 * The same-file function that a callee names: a function expression, a function declaration, or the initializer of a
 * variable, or `null` for any other callee, such as a parameter.
 */
function calledFunction(sourceCode: SourceCode, callee: ESTree.Expression) {
	const node = unwrap(callee);
	if (node.type !== 'Identifier') return functionOf(node);

	const definition = onlyDefinition(sourceCode, node);
	if (definition === null) return null;

	const { type, node: declaration } = definition;
	switch (type) {
		case 'FunctionName':
			return declaration.type === 'TSDeclareFunction' ? declaration : functionOf(declaration);
		case 'Variable':
			return declaration.type === 'VariableDeclarator' && declaration.init !== null
				? functionOf(unwrap(declaration.init))
				: null;
		case 'Parameter':
		case 'CatchClause':
		case 'ClassName':
		case 'ImportBinding':
		case 'ImplicitGlobalVariable':
			return null;
	}
}
