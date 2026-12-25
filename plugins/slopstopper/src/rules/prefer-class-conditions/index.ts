import { type Context, defineRule, type ESTree, type SourceCode } from '@oxlint/plugins';

import { firstConstInitializer, resolvedVariable } from '#ast/bindings.ts';
import { unwrap } from '#ast/discriminant.ts';
import { isUndefined } from '#ast/literals.ts';

/** Reports a condition in a `cn` call that another form of `cn` or `tv` states more directly. */
export const PREFER_CLASS_CONDITIONS = defineRule({
	meta: {
		type: 'suggestion',
		fixable: 'code',
		docs: { description: 'Prefer the most direct form for conditional classes in `cn`.' },
		messages: {
			object: 'Use `{ {{key}}: {{condition}} }`. `cn` adds a class when its condition holds, so the empty branch is unnecessary.',
			ternary:
				'Use one ternary on `{{condition}}` instead of two opposite conditions, which hide that exactly one class applies.',
			variants:
				'Use a `tv` variant for `{{subject}}` instead of one condition per value. The variant lists every value in one place.',
		},
		schema: [],
	},
	create(context) {
		return {
			CallExpression({ callee, arguments: classes }) {
				if (callee.type !== 'Identifier' || callee.name !== 'cn') return;

				const conditions: Condition[] = [];
				for (const argument of classes) {
					if (argument.type === 'SpreadElement') continue;

					const node = unwrap(argument);
					if (node.type === 'ObjectExpression') {
						collectConditions(context.sourceCode, conditions, node);
					} else {
						checkEmptyBranch(context, node);
					}
				}
				checkRelated(context, conditions);
			},
		};
	},
});

/** Adds each static `class: condition` property of an object argument. */
function collectConditions(
	sourceCode: SourceCode,
	conditions: Condition[],
	object: ESTree.ObjectExpression,
) {
	for (const property of object.properties) {
		if (property.type === 'SpreadElement') continue;

		const { key, computed } = property;
		const test = unwrap(property.value);
		const text = sourceCode.getText(key);
		conditions.push({
			object,
			test,
			text: sourceCode.getText(test),
			value: computed || key.type === 'Literal' ? text : `'${text}'`,
		});
	}
}

/** Reports `test ? 'a' : null`, `test ? null : 'a'`, and `test && 'a'`. */
function checkEmptyBranch(context: Context, node: ESTree.Expression) {
	const { sourceCode } = context;
	const choice = singleClass(sourceCode, node);
	if (choice === null) return;

	const key = classKey(sourceCode, choice.value);
	if (key === null) return;

	const condition = choice.negated
		? negatedText(sourceCode, choice.test)
		: sourceCode.getText(choice.test);
	const diagnostic = { node, messageId: 'object', data: { key, condition } } as const;
	const { length: comments } = sourceCode.getCommentsInside(node);
	if (comments > 0) {
		context.report(diagnostic);
		return;
	}
	context.report({
		...diagnostic,
		fix: fixer => fixer.replaceText(node, `{ ${key}: ${condition} }`),
	});
}

/** The class and test of a choice between one class and nothing, or `null` for any other expression. */
function singleClass(sourceCode: SourceCode, node: ESTree.Expression) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these expressions choose a value, so `default` covers the rest.
	switch (node.type) {
		case 'ConditionalExpression': {
			const { test, consequent, alternate } = node;
			if (isEmptyClass(sourceCode, alternate)) {
				return { test, value: consequent, negated: false };
			}
			return isEmptyClass(sourceCode, consequent)
				? { test, value: alternate, negated: true }
				: null;
		}
		case 'LogicalExpression':
			return node.operator === '&&'
				? { test: node.left, value: node.right, negated: false }
				: null;
		default:
			return null;
	}
}

/** Whether `cn` ignores a value: `null`, `undefined`, `false`, or an empty string. */
function isEmptyClass(sourceCode: SourceCode, expression: ESTree.Expression) {
	const node = unwrap(expression);
	if (node.type !== 'Literal') return isUndefined(sourceCode, node);

	const { value } = node;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- `cn` ignores only these literals, so `default` covers the rest.
	switch (value) {
		case null:
		case false:
		case '':
			return true;
		default:
			return false;
	}
}

/**
 * The object key for a class that is certainly a string: a string literal, or a `const` that holds one. Returns `null`
 * for any other value because an object key would turn `undefined` or an array into a class name.
 */
function classKey(sourceCode: SourceCode, expression: ESTree.Expression) {
	const node = unwrap(expression);
	if (isString(node)) return sourceCode.getText(node);
	if (node.type !== 'Identifier') return null;

	const variable = resolvedVariable(sourceCode, node);
	const init = variable === null ? null : firstConstInitializer(variable);
	return init !== null && isString(unwrap(init)) ? `[${node.name}]` : null;
}

function isString(node: ESTree.Expression) {
	return node.type === 'Literal' && typeof node.value === 'string' && node.value !== '';
}

/** Reports the first pair of opposite conditions, or else several values of one subject. */
function checkRelated(context: Context, conditions: readonly Condition[]) {
	const { sourceCode } = context;
	for (const [index, condition] of conditions.entries()) {
		const opposite = negatedText(sourceCode, condition.test);
		const other = conditions.find(
			({ text }, position) => position > index && text === opposite,
		);
		if (typeof other !== 'undefined') {
			reportOpposites(context, condition, other);
			return;
		}
	}

	const subjects = new Set<string>();
	for (const { test } of conditions) {
		if (test.type !== 'BinaryExpression' || test.operator !== '===') continue;

		const subject = sourceCode.getText(test.left);
		if (subjects.has(subject)) {
			context.report({ node: test, messageId: 'variants', data: { subject } });
			return;
		}
		subjects.add(subject);
	}
}

function negatedText(sourceCode: SourceCode, test: ESTree.Expression) {
	const text = sourceCode.getText(test);

	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these expressions negate without parentheses, so `default` covers the rest.
	switch (test.type) {
		case 'Identifier':
		case 'MemberExpression':
		case 'CallExpression':
			return `!${text}`;
		case 'UnaryExpression':
			return test.operator === '!' ? sourceCode.getText(test.argument) : `!(${text})`;
		case 'BinaryExpression': {
			const operator = oppositeEquality(test.operator);
			return operator === null || test.left.type === 'PrivateIdentifier'
				? `!(${text})`
				: `${sourceCode.getText(test.left)} ${operator} ${sourceCode.getText(test.right)}`;
		}
		default:
			return `!(${text})`;
	}
}

function oppositeEquality(operator: string) {
	switch (operator) {
		case '===':
			return '!==';
		case '!==':
			return '===';
		default:
			return null;
	}
}

function reportOpposites(context: Context, first: Condition, second: Condition) {
	const negated = first.test.type === 'UnaryExpression' && first.test.operator === '!';
	const [positive, negative] = negated ? [second, first] : [first, second];
	const { object, text: condition } = positive;
	const diagnostic = { node: second.test, messageId: 'ternary', data: { condition } } as const;
	const { length: comments } = context.sourceCode.getCommentsInside(object);
	if (object !== negative.object || object.properties.length !== 2 || comments > 0) {
		context.report(diagnostic);
		return;
	}
	context.report({
		...diagnostic,
		fix: fixer =>
			fixer.replaceText(object, `${condition} ? ${positive.value} : ${negative.value}`),
	});
}

interface Condition {
	readonly object: ESTree.ObjectExpression;
	readonly test: ESTree.Expression;
	readonly text: string;
	/** The class as an expression outside of the object. */
	readonly value: string;
}
