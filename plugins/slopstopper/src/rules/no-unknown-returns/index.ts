import type { Context, CreateRule, ESTree, SourceCode } from '@oxlint/plugins';

import {
	bindingAnnotation,
	constInitializer,
	resolvedVariable,
	unwrittenDefinition,
} from '#ast/bindings.ts';
import { isKnownBeforeErasure } from '#ast/known-values.ts';
import { functionLabel, messageLabel } from '#ast/labels.ts';
import type { Signature } from '#ast/parameters.ts';
import { isWithin } from '#ast/ranges.ts';
import { ReturnContracts } from '#ast/return-types.ts';
import { fullyExpanded, written } from '#ast/type-aliases.ts';
import { returnTypeOf, type TypeServices, typeServicesOf } from '#type-services.ts';

/**
 * Reports a return type that hands unknown to callers, including through a promise.
 */
export const NO_UNKNOWN_RETURNS = {
	meta: {
		type: 'problem',
		docs: {
			description: 'Disallow return types that resolve to `unknown` or `Promise<unknown>`.',
		},
		messages: {
			unknownReturn:
				'The return type `{{type}}` of {{function}} hands `unknown` to every caller. Keep the known result type or validate untrusted data inside {{function}}.',
			inferredUnknown:
				'The inferred return type of {{function}} hands `unknown` to every caller. Validate the value inside {{function}}.',
		},
		schema: [],
	},
	create(context, contracts = new ReturnContracts(context.sourceCode)) {
		const services = typeServicesOf(context.sourceCode);
		return {
			ArrowFunctionExpression: node => checkFunction(context, services, contracts, node),
			FunctionDeclaration: node => checkFunction(context, services, contracts, node),
			FunctionExpression: node => checkFunction(context, services, contracts, node),
			TSDeclareFunction: node => checkReturnType(context, contracts, node),
			TSEmptyBodyFunctionExpression: node => checkReturnType(context, contracts, node),
			TSCallSignatureDeclaration: node => checkReturnType(context, contracts, node),
			TSConstructSignatureDeclaration: node => checkReturnType(context, contracts, node),
			TSConstructorType: node => checkReturnType(context, contracts, node),
			TSFunctionType: node => checkReturnType(context, contracts, node),
			TSMethodSignature: node => checkReturnType(context, contracts, node),
		};
	},
} satisfies CreateRule;

function checkFunction(
	context: Context,
	services: TypeServices | null,
	contracts: ReturnContracts,
	node: ESTree.Function | ESTree.ArrowFunctionExpression,
) {
	if (node.returnType !== null && typeof node.returnType !== 'undefined') {
		checkReturnType(context, contracts, node);
		return;
	}
	if (node.body === null || node.generator) return;

	if (services !== null && !inferredUnknown(services, node)) return;

	const origin = returnedUnknownOrigin(context.sourceCode, services, node, node.body);
	if (origin === 'erasure' || (services === null && origin === null)) return;

	context.report({
		node: node.id ?? node,
		messageId: 'inferredUnknown',
		data: { function: functionLabel(node) },
	});
}

/** Reports the return type of a signature when it resolves to `unknown`. */
function checkReturnType(context: Context, contracts: ReturnContracts, signature: Signature) {
	const { sourceCode } = context;
	const { returnType } = signature;
	if (returnType === null || typeof returnType === 'undefined') return;

	const { typeAnnotation } = returnType;
	const { unknown } = contracts.get(typeAnnotation);
	if (!unknown) return;

	context.report({
		node: typeAnnotation,
		messageId: 'unknownReturn',
		data: {
			type: messageLabel(sourceCode.getText(typeAnnotation)),
			function: functionLabel(signature),
		},
	});
}

function inferredUnknown(
	services: TypeServices,
	node: ESTree.Function | ESTree.ArrowFunctionExpression,
) {
	const type = returnTypeOf(services, node);
	if (type === null || type.isTypeParameter()) return false;

	const { checker } = services;
	return checker.getAwaitedType(type) === checker.getUnknownType();
}

/**
 * Without type information, only a straight-line body proves that a binding returned directly has not been narrowed.
 * An earlier effect, guard or branch would require control-flow analysis.
 */
function returnedUnknownOrigin(
	sourceCode: SourceCode,
	services: TypeServices | null,
	owner: ESTree.Function | ESTree.ArrowFunctionExpression,
	body: ESTree.BlockStatement | ESTree.Expression,
) {
	if (body.type !== 'BlockStatement') {
		return body.type === 'Identifier' ? unknownOrigin(sourceCode, services, owner, body) : null;
	}

	const { body: statements } = body;
	const last = statements.at(-1);
	if (last?.type !== 'ReturnStatement' || last.argument === null) return null;
	if (last.argument.type !== 'Identifier') return null;
	for (const statement of statements) {
		if (statement === last) break;
		if (statement.type !== 'VariableDeclaration' || statement.kind !== 'const') return null;
	}
	return unknownOrigin(sourceCode, services, owner, last.argument);
}

/** An annotated raw binding or a known value whose local annotation already reports the loss. */
function unknownOrigin(
	sourceCode: SourceCode,
	services: TypeServices | null,
	owner: ESTree.Function | ESTree.ArrowFunctionExpression,
	node: ESTree.Expression,
	visited = new Set<ESTree.Node>(),
): 'raw' | 'erasure' | null {
	if (node.type !== 'Identifier' || visited.has(node)) return null;
	visited.add(node);

	const variable = resolvedVariable(sourceCode, node);
	if (variable === null) return null;

	const definition = unwrittenDefinition(variable);
	if (definition === null || !isWithin(definition.name.range, owner.range)) return null;

	const init = constInitializer(definition);
	const annotation = bindingAnnotation(definition);
	if (annotation === null) {
		return init === null ? null : unknownOrigin(sourceCode, services, owner, init, visited);
	}

	const { type } = fullyExpanded(sourceCode, written(annotation.typeAnnotation));
	if (type.type !== 'TSUnknownKeyword') return null;

	return init !== null && isKnownBeforeErasure(sourceCode, services, init) ? 'erasure' : 'raw';
}
