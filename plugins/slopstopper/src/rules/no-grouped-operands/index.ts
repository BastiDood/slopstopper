import type { CreateRule, ESTree, Fix, SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { hasNode } from '#ast/has-node.ts';
import { isAndOr } from '#ast/logical-operands.ts';
import { openingParenthesis } from '#ast/negation.ts';
import { propertyName } from '#ast/property-keys.ts';
import { dropsComment } from '#ast/ranges.ts';

export const NO_GROUPED_OPERANDS = {
	meta: {
		type: 'suggestion',
		fixable: 'code',
		docs: { description: 'Bind grouped operands before using their values.' },
		messages: {
			operand:
				'Bind the selected value to a local before using it here. Keep the selection on the same execution path.',
			grouped:
				'Remove the grouping parentheses if redundant. Otherwise bind the result to a local before using it.',
		},
		schema: [
			{
				type: 'object',
				properties: { preferDestructuring: { type: 'boolean' } },
				additionalProperties: false,
			},
		],
	},
	create(context, claimed?: WeakSet<ESTree.Node>) {
		const { sourceCode } = context;
		const option = onlyElement(context.options);
		const preferDestructuring =
			typeof option === 'object' &&
			option !== null &&
			!Array.isArray(option) &&
			option.preferDestructuring === true;

		return {
			AwaitExpression: check,
			YieldExpression: check,
			// The fallback rule visits the right operand before we decide whether to report its parent.
			'LogicalExpression:exit': selection,
			ConditionalExpression: selection,
		};

		function selection(node: ESTree.LogicalExpression | ESTree.ConditionalExpression) {
			if (
				!isOperand(node) ||
				claimed?.has(node) === true ||
				openingParenthesis(sourceCode, node) === null
			) {
				return;
			}
			context.report({ node, messageId: 'operand' });
		}

		function check(node: ESTree.AwaitExpression | ESTree.YieldExpression) {
			const { parent } = node;
			const opening = openingParenthesis(sourceCode, node);
			if (opening === null) return;

			// Native destructuring can leave the original receiver's parentheses around an initializer.
			// A classic `for` initializer forbids ungrouped `in` inside a `yield` operand.
			if (
				parent.type === 'VariableDeclarator' &&
				parent.init === node &&
				(node.type !== 'YieldExpression' || parent.parent.parent?.type !== 'ForStatement')
			) {
				const closing = sourceCode.getTokenAfter(node);
				if (closing === null) return;
				context.report({
					node,
					messageId: 'grouped',
					fix: fixer => [fixer.remove(opening), fixer.remove(closing)],
				});
				return;
			}
			if (
				node.type === 'AwaitExpression' &&
				parent.type === 'MemberExpression' &&
				parent.object === node
			) {
				const target = bindingOf(parent);
				if (
					preferDestructuring &&
					target !== null &&
					!parent.computed &&
					parent.property.type === 'Identifier' &&
					parent.property.name === target.name
				) {
					return;
				}
				context.report({
					node,
					messageId: 'grouped',
					fix: () =>
						target === null ? null : fixAwaitedMember(sourceCode, node, parent, target),
				});
				return;
			}

			// A sole argument shares its surrounding parentheses with the call.
			// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only argument lists own the closing delimiter here.
			switch (parent.type) {
				case 'CallExpression':
				case 'NewExpression':
				case 'ImportExpression': {
					const closing = sourceCode.getTokenAfter(node);
					if (closing?.range[1] === parent.range[1]) return;
					break;
				}
			}

			context.report({ node, messageId: 'grouped' });
		}
	},
} satisfies CreateRule;

/** Identify consumers of a grouped selection, preserving ordinary boolean grouping. */
function isOperand(node: ESTree.LogicalExpression | ESTree.ConditionalExpression) {
	const { parent } = node;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only consumers that force grouping matter.
	switch (parent.type) {
		case 'LogicalExpression':
			// Keep && and || groups together. Mixing either with ?? requires a separate selection.
			return node.type === 'ConditionalExpression' || isAndOr(node) !== isAndOr(parent);
		case 'ConditionalExpression':
			return (
				parent.test === node && node.type === 'LogicalExpression' && node.operator === '??'
			);
		case 'BinaryExpression':
		case 'AwaitExpression':
			return true;
		case 'UnaryExpression':
			// Boolean negation belongs to no-negated-group and prefer-de-morgan.
			return parent.operator !== '!' || !isAndOr(node);
		case 'MemberExpression':
			return parent.object === node;
		case 'CallExpression':
		case 'NewExpression':
			return parent.callee === node;
		case 'TaggedTemplateExpression':
			return parent.tag === node;
		default:
			return false;
	}
}

function bindingOf(member: ESTree.MemberExpression) {
	const { parent } = member;
	return !member.optional &&
		parent.type === 'VariableDeclarator' &&
		parent.init === member &&
		parent.id.type === 'Identifier' &&
		!hasNode(parent.id.typeAnnotation) &&
		parent.definite !== true &&
		parent.parent.type === 'VariableDeclaration' &&
		!parent.parent.kind.endsWith('using')
		? parent.id
		: null;
}

/** Object patterns preserve indexed reads without invoking an iterator. */
function fixAwaitedMember(
	sourceCode: SourceCode,
	awaited: ESTree.AwaitExpression,
	{ property, computed }: ESTree.MemberExpression,
	id: ESTree.BindingIdentifier,
) {
	const { range } = id.parent;
	const name = propertyName(property, computed);
	if (name === null || dropsComment(sourceCode, { range, kept: [awaited.range] })) {
		return null;
	}

	const binding = name === id.name ? id.name : `${sourceCode.getText(property)}: ${id.name}`;
	return [{ range, text: `{ ${binding} } = ${sourceCode.getText(awaited)}` }] satisfies Fix[];
}
