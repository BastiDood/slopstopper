import { defineRule, type ESTree } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { arrayKind, LocalValues } from '#ast/array-values.ts';
import {
	BindingIndex,
	constInitializer,
	isBuiltinConstructor,
	unwrittenDefinition,
} from '#ast/bindings.ts';
import { methodTarget } from '#ast/known-arrays.ts';
import { hasOptionalLink } from '#ast/members.ts';
import { globalTypeName } from '#ast/type-aliases.ts';
import { isDefaultLibraryMember, type TypeServices, typeServicesOf } from '#type-services.ts';

export const PREFER_ITERATOR_COLLECTION = defineRule({
	meta: {
		type: 'suggestion',
		docs: {
			description: 'Collect a standard iterator once, after any compatible iterator helpers.',
		},
		messages: {
			report: '{{advice}} Keep the snapshot if a callback depends on the array, mutation visibility or evaluation order.',
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		const services = typeServicesOf(sourceCode) ?? new LocalValues(sourceCode);
		const bindings = new BindingIndex(sourceCode);
		return {
			ArrayExpression(node) {
				const element = onlyElement(node.elements);
				if (element?.type === 'SpreadElement') check(node, element.argument, false);
			},
			CallExpression(node) {
				if (node.callee.type !== 'MemberExpression' || node.optional) return;

				const target = methodTarget(node.callee);
				if (target === null) return;
				switch (target.name) {
					case 'from': {
						if (!isBuiltinConstructor(sourceCode, target.object, 'Array')) return;

						const argument = onlyElement(node.arguments);
						if (argument !== null && argument.type !== 'SpreadElement') {
							check(node, argument, false);
						}
						break;
					}
					case 'toArray':
						if (node.arguments.length === 0) check(node, target.object, true);
						break;
					default:
						break;
				}
			},
		};

		function check(
			collection: ESTree.Expression,
			source: ESTree.Expression,
			explicit: boolean,
		) {
			if (source.type !== 'CallExpression' || hasOptionalLink(source)) return;

			const advice = collectionAdvice(collection, explicit);
			if (advice !== null && standardIterator(bindings, services, source)) {
				context.report({ node: collection, messageId: 'report', data: { advice } });
			}
		}
	},
});

function collectionAdvice(node: ESTree.Expression, explicit: boolean) {
	const { parent } = node;
	if (
		parent.type === 'MemberExpression' &&
		parent.object === node &&
		parent.parent.type === 'CallExpression' &&
		parent.parent.callee === parent &&
		!parent.optional &&
		!parent.parent.optional &&
		parent.parent.arguments.length === 1
	) {
		const callback = onlyElement(parent.parent.arguments);
		if (
			callback?.type === 'ArrowFunctionExpression' &&
			callback.params.length <= 2 &&
			!callback.params.some(param => param.type === 'RestElement')
		) {
			const target = methodTarget(parent);
			if (target === null) return null;
			switch (target.name) {
				case 'every':
				case 'some':
				case 'find':
					return 'Call the terminal method directly on the iterator.';
				case 'map':
				case 'filter':
					return 'Move .toArray() after the iterator transformation.';
				default:
					break;
			}
		}
	}
	return explicit ? null : 'Use .toArray() to collect this iterator.';
}

function standardIterator(
	bindings: BindingIndex,
	services: LocalValues | TypeServices,
	{ callee, arguments: args }: ESTree.CallExpression,
): boolean {
	const target = methodTarget(callee);
	if (target === null) return false;

	const { object, name, property } = target;
	switch (name) {
		case 'map':
		case 'filter':
		case 'take':
		case 'drop':
			return object.type === 'CallExpression' && standardIterator(bindings, services, object);
		case 'keys':
		case 'values':
		case 'entries':
			if (args.length > 0) return false;
			return services instanceof LocalValues
				? arrayKind(services, object) !== null || localCollection(bindings, object)
				: isDefaultLibraryMember(services, isCollection, property);
		default:
			return false;
	}
}

function localCollection(bindings: BindingIndex, object: ESTree.Expression) {
	if (object.type !== 'Identifier') return false;

	const variable = bindings.resolve(object);
	if (variable === null) return false;

	const definition = unwrittenDefinition(variable);
	if (definition === null) return false;

	const { sourceCode } = bindings;
	const annotation = definition.name.typeAnnotation?.typeAnnotation;
	if (annotation?.type === 'TSTypeReference') {
		const name = globalTypeName(sourceCode, annotation);
		return name !== null && isCollection(name);
	}

	const init = constInitializer(definition);
	return (
		init?.type === 'NewExpression' &&
		(isBuiltinConstructor(sourceCode, init.callee, 'Map') ||
			isBuiltinConstructor(sourceCode, init.callee, 'Set'))
	);
}

function isCollection(name: string) {
	switch (name) {
		case 'Array':
		case 'ReadonlyArray':
		case 'Map':
		case 'ReadonlyMap':
		case 'Set':
		case 'ReadonlySet':
			return true;
		default:
			return false;
	}
}
