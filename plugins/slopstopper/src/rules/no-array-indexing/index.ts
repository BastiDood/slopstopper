import { defineRule, type ESTree, type SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { arrayKind, LocalValues } from '#ast/array-values.ts';
import { unwrap } from '#ast/discriminant.ts';
import { hasNode } from '#ast/has-node.ts';
import { methodName, methodTarget } from '#ast/known-arrays.ts';
import { negatedNumber } from '#ast/literals.ts';
import { hasOptionalLink, isCallee, isWriteTarget, outermostWrapper } from '#ast/members.ts';
import { hasPreferredFind } from '#ast/preferred-array-lookups.ts';
import { literalKey } from '#ast/property-keys.ts';
import { dropsComment } from '#ast/ranges.ts';
import { typeServicesOf } from '#type-services.ts';

export const NO_ARRAY_INDEXING = defineRule({
	meta: {
		type: 'suggestion',
		docs: {
			description: 'Destructure fixed array positions and use .at() for backward offsets.',
		},
		hasSuggestions: true,
		messages: {
			destructure:
				'Destructure the array at position {{index}}. Check required values with `typeof` and validate the rest length when the count matters.',
			tuple: 'Destructure tuple position {{index}} directly into the binding.',
			inlineTuple: 'Destructure tuple position {{index}} before using the value.',
			negative:
				'Negative bracket keys read named properties. Use .at({{index}}) to count from the end.',
			bind: 'Destructure this position. Suppress the diagnostic if iteration changes the result or has side effects.',
		},
		schema: [
			{
				type: 'object',
				properties: {
					checkInlineTuples: { type: 'boolean' },
					preferFind: { type: 'boolean' },
				},
				additionalProperties: false,
			},
		],
	},
	create(context) {
		const { sourceCode } = context;
		const locals = new LocalValues(sourceCode);
		const services = typeServicesOf(sourceCode) ?? locals;
		const option = onlyElement(context.options);
		const settings =
			typeof option === 'object' && option !== null && !Array.isArray(option) ? option : {};
		const checkInlineTuples = settings.checkInlineTuples === true;
		const preferFind = settings.preferFind === true;

		return {
			MemberExpression(node) {
				if (!node.computed) return;

				const wrapper = outermostWrapper(node);
				if (isWriteTarget(wrapper) || isCallee(wrapper)) return;

				check(node, node.object, unwrap(node.property));
			},
			CallExpression(node) {
				const target = methodTarget(node.callee);
				if (target?.name !== 'at') return;

				const argument = onlyElement(node.arguments);
				if (argument === null || argument.type === 'SpreadElement') return;

				check(node, target.object, unwrap(argument));
			},
		};

		function check(
			node: ESTree.MemberExpression | ESTree.CallExpression,
			object: ESTree.Expression,
			key: ESTree.Expression,
		) {
			const init = key.type === 'Identifier' ? locals.constant(key) : null;
			const index = literalPosition(init === null ? key : unwrap(init));
			if (index === null) return;

			const direct = isDirectBinding(node);
			if (
				direct &&
				node.type === 'MemberExpression' &&
				node.property.type === 'Literal' &&
				typeof node.property.value === 'number'
			) {
				// Only Oxlint skips parenthesized keys such as xs[(0)].
				// oxlint-disable-next-line typescript/no-unnecessary-condition -- The plugin types assume Oxlint, but ESLint also runs this rule.
				if (context.languageOptions.parser.name !== 'oxlint') return;

				const before = sourceCode.getTokenBefore(node.property);
				if (before?.value !== '(') return;
			}

			const kind = arrayKind(services, object);
			if (kind === null && !checkInlineTuples) return;
			if (index < 0) {
				if (kind !== null && node.type === 'MemberExpression') {
					context.report({ node, messageId: 'negative', data: { index: String(index) } });
				}
				return;
			}
			if (
				index === 0 &&
				node.type === 'MemberExpression' &&
				!node.optional &&
				node.property.type === 'Literal' &&
				node.property.value === 0 &&
				lastSlice(object)
			) {
				return;
			}
			if (preferFind && index === 0 && hasPreferredFind(node, services)) return;

			if (kind === null || (kind === 'tuple' && !direct)) {
				if (
					checkInlineTuples &&
					!hasOptionalLink(node) &&
					(kind === 'tuple' ||
						(services instanceof LocalValues &&
							object.type === 'MemberExpression' &&
							services.isTupleMember(object)))
				) {
					context.report({
						node,
						messageId: 'inlineTuple',
						data: { index: String(index) },
					});
				}
				return;
			}

			const fix =
				key.type === 'Literal' ? binding(sourceCode, { node, object, index }) : null;
			context.report({
				node,
				messageId: kind === 'tuple' ? 'tuple' : 'destructure',
				data: { index: String(index) },
				suggest: fix === null ? null : [{ messageId: 'bind', fix: () => fix }],
			});
		}
	},
});

/** Native prefer-destructuring owns direct numeric reads in unannotated declarations and plain assignments. */
function isDirectBinding(node: ESTree.MemberExpression | ESTree.CallExpression) {
	const { parent } = node;
	return parent.type === 'VariableDeclarator'
		? parent.init === node &&
				(!('typeAnnotation' in parent.id) || !hasNode(parent.id.typeAnnotation))
		: parent.type === 'AssignmentExpression' &&
				parent.operator === '=' &&
				parent.right === node;
}

function literalPosition(key: ESTree.Expression) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only literal keys and unary signs give a fixed position.
	switch (key.type) {
		case 'Literal':
			return arrayIndex(key.value);
		case 'TemplateLiteral': {
			if (key.expressions.length > 0) return null;

			const quasi = onlyElement(key.quasis);
			return arrayIndex(quasi?.value.cooked);
		}
		case 'UnaryExpression': {
			if (key.operator === '+' && key.argument.type === 'Literal') {
				return arrayIndex(key.argument.value);
			}

			const negative = negatedNumber(key);
			return arrayIndex(negative);
		}
		default:
			return null;
	}
}

function arrayIndex(value: unknown) {
	const name = literalKey(value);
	if (name === null) return null;

	const index = Number(name);
	return Number.isSafeInteger(index) && index < 4_294_967_295 && String(index) === name
		? index
		: null;
}

/** Unicorn handles slice(-1)[0] and one-element slices between adjacent negative offsets. */
function lastSlice(object: ESTree.Expression) {
	const call = unwrap(object);
	if (call.type !== 'CallExpression' || methodName(call.callee) !== 'slice') return false;

	const [start, end, ...rest] = call.arguments;
	if (rest.length > 0) return false;
	if (typeof start === 'undefined' || start.type === 'SpreadElement') return false;

	const offset = negatedNumber(start);

	return typeof end === 'undefined'
		? offset === -1
		: offset !== null &&
				offset < -1 &&
				Number.isSafeInteger(offset) &&
				end.type !== 'SpreadElement' &&
				negatedNumber(end) === offset + 1;
}

/** A lone skipped element stays readable. Avoid generating long runs of elisions for distant positions. */
function binding(
	sourceCode: SourceCode,
	{
		node,
		object,
		index,
	}: {
		node: ESTree.MemberExpression | ESTree.CallExpression;
		object: ESTree.Expression;
		index: number;
	},
) {
	const { parent } = node;
	if (
		index > 1 ||
		node.optional ||
		parent.type !== 'VariableDeclarator' ||
		parent.init !== node ||
		parent.id.type !== 'Identifier' ||
		hasNode(parent.id.typeAnnotation) ||
		parent.parent.type !== 'VariableDeclaration' ||
		parent.parent.kind !== 'const' ||
		object.type === 'SequenceExpression' ||
		dropsComment(sourceCode, { range: parent.range, kept: [object.range] })
	) {
		return null;
	}

	const pattern = index === 0 ? `[${parent.id.name}]` : `[, ${parent.id.name}]`;
	return { range: parent.range, text: `${pattern} = ${sourceCode.getText(object)}` };
}
