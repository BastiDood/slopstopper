import { defineRule, type ESTree, type Variable } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { arrayKind, LocalValues } from '#ast/array-values.ts';
import { BindingIndex, isExportedVariable } from '#ast/bindings.ts';
import { holdsStatements } from '#ast/decisions.ts';
import { unwrap } from '#ast/discriminant.ts';
import { isStandardArrayMethod, type MethodTarget, methodTarget } from '#ast/known-arrays.ts';
import { messageLabel } from '#ast/labels.ts';
import { type TypeServices, typeServicesOf } from '#type-services.ts';

/** Fusing array passes can change callback order, indices, and the array passed to each callback. */
export const NO_ARRAY_FILTER_MAP = defineRule({
	meta: {
		type: 'suggestion',
		docs: {
			description:
				'Disallow consecutive eager array `.filter` and `.map` passes in favor of one pass.',
		},
		messages: {
			arrayFilterMap:
				'Consecutive `.{{first}}` and `.{{second}}` passes on `{{receiver}}` allocate an intermediate array. Combine them in one pass if callback behavior permits.',
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		const bindings = new BindingIndex(sourceCode);
		const services = typeServicesOf(sourceCode) ?? new LocalValues(bindings);
		return {
			CallExpression(node) {
				const outer = passOf(node);
				if (outer === null) return;

				const receiver = unwrap(outer.object);
				const initial =
					receiver.type === 'Identifier'
						? intermediate(bindings, receiver, node)
						: receiver;
				const inner = initial?.type === 'CallExpression' ? passOf(initial) : null;
				if (
					inner === null ||
					!isArrayReceiver(services, inner) ||
					!isArrayReceiver(services, outer)
				) {
					return;
				}
				context.report({
					node,
					messageId: 'arrayFilterMap',
					data: {
						receiver: messageLabel(sourceCode.getText(inner.object)),
						first: inner.name,
						second: outer.name,
					},
				});
			},
		};
	},
});

function passOf({ callee }: ESTree.CallExpression) {
	const target = methodTarget(callee);
	if (target === null) return null;
	switch (target.name) {
		case 'filter':
		case 'map':
			return target;
		default:
			return null;
	}
}

/** Follows a private const whose only reference is the receiver of a pass in the next statement. */
function intermediate(
	bindings: BindingIndex,
	receiver: ESTree.IdentifierReference,
	call: ESTree.CallExpression,
) {
	const variable = bindings.resolve(receiver);
	if (variable === null || variable.scope.type === 'global') {
		return null;
	}

	const binding = onlyElement(variable.defs);
	const definition = binding?.node;
	if (definition?.type !== 'VariableDeclarator' || definition.init === null) return null;

	const declaration = definition.parent;
	if (
		declaration.type !== 'VariableDeclaration' ||
		declaration.kind !== 'const' ||
		onlyElement(declaration.declarations) !== definition ||
		definition.id.type !== 'Identifier' ||
		!holdsStatements(declaration.parent) ||
		!hasSoleRead(variable, receiver) ||
		isExportedVariable(variable)
	) {
		return null;
	}

	let statement: ESTree.Node = call;
	while (statement.parent !== null && statement.parent !== declaration.parent) {
		statement = statement.parent;
	}

	if (statement.parent !== declaration.parent) return null;

	const next = bindings.sourceCode.getTokenAfter(declaration);
	if (next === null) return null;

	const [nextStart] = next.range;
	const [statementStart] = statement.range;
	if (nextStart !== statementStart) return null;

	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only directly evaluated statement expressions count.
	switch (statement.type) {
		case 'VariableDeclaration':
		case 'ExpressionStatement':
		case 'ReturnStatement':
			return unwrap(definition.init);
		default:
			return null;
	}
}

/** Stop on the first other use, without copying every reference into a reads array. */
function hasSoleRead(variable: Variable, receiver: ESTree.IdentifierReference) {
	return variable.references.every(
		reference =>
			reference.init ||
			(reference.identifier === receiver && reference.from === variable.scope),
	);
}

/**
 * Whether the receiver of the inner pass is an array. With type information, the method has to resolve to the standard
 * array method.
 */
function isArrayReceiver(services: TypeServices | LocalValues, { object, property }: MethodTarget) {
	return services instanceof LocalValues
		? arrayKind(services, object) !== null
		: isStandardArrayMethod(services, property);
}
