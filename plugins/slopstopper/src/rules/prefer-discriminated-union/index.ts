import { type Context, defineRule, type ESTree } from '@oxlint/plugins';

import { BindingIndex, firstConstInitializer } from '#ast/bindings.ts';
import { unwrap } from '#ast/discriminant.ts';
import { outermostUse, outermostWrapper } from '#ast/members.ts';
import { literalKey, propertyName } from '#ast/property-keys.ts';

import { schemaFunction, schemaLibrary } from './library.ts';

/** Reports a Valibot or Zod union of object schemas that a shared literal property tells apart. */
export const PREFER_DISCRIMINATED_UNION = defineRule({
	meta: {
		type: 'suggestion',
		hasSuggestions: true,
		docs: {
			description: 'Prefer a discriminated union schema for objects with a literal tag.',
		},
		messages: {
			discriminate:
				'Use `{{target}}` with the tag `{{tag}}`. `{{name}}` tries every option and hides which one failed.',
			rewrite: 'Replace `{{name}}` with `{{target}}`. This changes the reported issues.',
		},
		schema: [],
	},
	create(context) {
		const bindings = new BindingIndex(context.sourceCode);
		return {
			ImportDeclaration(node) {
				if (schemaLibrary(node) === null) return;
				for (const { references } of context.sourceCode.getDeclaredVariables(node)) {
					for (const { identifier } of references) {
						const call = calledFrom(identifier);
						if (call !== null) checkCall(context, bindings, call);
					}
				}
			},
		};
	},
});

/** The call whose callee is an identifier, or its member that names a union, as in `union(...)` or `v.union(...)`. */
function calledFrom(identifier: ESTree.Node) {
	const { parent } = identifier;
	if (parent?.type !== 'MemberExpression' || parent.object !== identifier) {
		return callOf(outermostUse(identifier));
	}

	// Most members of a schema library build other schemas, so skip them before resolving anything.
	const { property } = parent;
	return property.type === 'Identifier' && isUnion(property.name)
		? callOf(outermostWrapper(parent))
		: null;
}

/** The call whose callee is a node, or `null` when the node is used in any other way. */
function callOf(callee: ESTree.Node) {
	const { parent } = callee;
	return parent?.type === 'CallExpression' && parent.callee === callee ? parent : null;
}

function isUnion(name: string) {
	switch (name) {
		case 'union':
		case 'unionAsync':
			return true;
		default:
			return false;
	}
}

function checkCall(
	context: Context,
	bindings: BindingIndex,
	{ callee, arguments: [first] }: ESTree.CallExpression,
) {
	const union = schemaFunction(bindings, callee);
	if (union === null || typeof first === 'undefined' || first.type === 'SpreadElement') return;

	const { library, name, member } = union;
	const target = discriminatedName(library, name);
	if (target === null) return;

	const tag = sharedTag(bindings, first);
	if (tag === null) return;

	const data = { name, target, tag };
	context.report({
		node: callee,
		messageId: 'discriminate',
		data,
		// A named import would need a second import, so only a namespace member has a rewrite.
		suggest:
			member === null
				? []
				: [
						{
							messageId: 'rewrite',
							data,
							fix: fixer => [
								fixer.replaceText(member, target),
								fixer.insertTextBefore(first, `${JSON.stringify(tag)}, `),
							],
						},
					],
	});
}

/** The discriminated counterpart of a union function, or `null` when the function is no union. */
function discriminatedName(library: 'valibot' | 'zod', name: string) {
	switch (name) {
		case 'union':
			return library === 'zod' ? 'discriminatedUnion' : 'variant';
		case 'unionAsync':
			return library === 'zod' ? null : 'variantAsync';
		default:
			return null;
	}
}

/** The property that holds a different literal in every option of a union, or `null` when no property does. */
function sharedTag(bindings: BindingIndex, options: ESTree.Expression) {
	const array = constantValue(bindings, options);
	if (array.type !== 'ArrayExpression' || array.elements.length < 2) return null;

	const branches: Map<string, Tag>[] = [];
	for (const element of array.elements) {
		if (element === null || element.type === 'SpreadElement') return null;

		const tags = literalTags(bindings, element);
		if (tags === null) return null;
		branches.push(tags);
	}

	const [head, ...rest] = branches;
	if (typeof head === 'undefined') return null;
	for (const [name, { owner, value }] of head) {
		const values = new Set([value]);
		for (const branch of rest) {
			const tag = branch.get(name);
			if (tag?.owner === owner) values.add(tag.value);
		}

		if (values.size === branches.length) return name;
	}
	return null;
}

/** The literal properties of an object schema by name, or `null` when the expression is no such schema. */
function literalTags(bindings: BindingIndex, expression: ESTree.Expression) {
	const call = constantValue(bindings, expression);
	if (call.type !== 'CallExpression') return null;

	const schema = schemaFunction(bindings, call.callee);
	if (schema === null || !isObjectSchema(schema.name)) return null;

	// oxlint-disable-next-line slopstopper/require-array-rest -- Only the first argument holds the properties.
	const [entries] = call.arguments;
	if (entries?.type !== 'ObjectExpression') return null;

	const tags = new Map<string, Tag>();
	for (const property of entries.properties) {
		if (property.type === 'SpreadElement') {
			// The spread can replace every earlier property.
			tags.clear();
			continue;
		}

		const key = propertyName(property.key, property.computed);
		if (key === null) continue;

		const tag = literalTag(bindings, property.value);
		if (tag !== null) tags.set(key, tag);
	}
	return tags;
}

/** The value of a `literal('a')` or `literal(Enum.Member)` schema, or `null` for any other schema. */
function literalTag(bindings: BindingIndex, expression: ESTree.Expression): Tag | null {
	const call = constantValue(bindings, expression);
	if (call.type !== 'CallExpression') return null;

	const schema = schemaFunction(bindings, call.callee);
	if (schema?.name !== 'literal') return null;

	// oxlint-disable-next-line slopstopper/require-array-rest -- Only the first argument holds the value.
	const [argument] = call.arguments;
	if (typeof argument === 'undefined' || argument.type === 'SpreadElement') return null;

	const value = unwrap(argument);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only literals and enum members have a value that the file fixes, so `default` covers the rest.
	switch (value.type) {
		case 'Literal':
			return {
				owner: null,
				value: literalKey(value.value) ?? bindings.sourceCode.getText(value),
			};
		case 'MemberExpression': {
			const { object, property, computed } = value;
			if (property.type === 'PrivateIdentifier') return null;

			const member = propertyName(property, computed);
			return member === null
				? null
				: { owner: bindings.sourceCode.getText(object), value: member };
		}
		default:
			return null;
	}
}

/** The initializer of a `const` that an expression names, or the expression itself. */
function constantValue(bindings: BindingIndex, expression: ESTree.Expression) {
	const node = unwrap(expression);
	if (node.type !== 'Identifier') return node;

	const variable = bindings.resolve(node);
	const init = variable === null ? null : firstConstInitializer(variable);
	return init === null ? node : unwrap(init);
}

function isObjectSchema(name: string) {
	switch (name) {
		case 'object':
		case 'objectAsync':
		case 'strictObject':
		case 'strictObjectAsync':
		case 'looseObject':
		case 'looseObjectAsync':
			return true;
		default:
			return false;
	}
}

interface Tag {
	/** The enum that holds the value, or `null` for a plain literal. Values of different owners are not comparable. */
	readonly owner: string | null;
	readonly value: string;
}
