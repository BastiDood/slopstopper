import { type Context, defineRule, type ESTree, type Variable } from '@oxlint/plugins';

import { BindingIndex, firstConstInitializer } from '#ast/bindings.ts';
import { unwrap } from '#ast/discriminant.ts';
import { methodName } from '#ast/known-arrays.ts';
import { isSvelteComponent } from '#ast/svelte.ts';

/** Matches the word `class` or `classes` in a name, as in `className`, `inputClass`, `class:list`, or `active-class`. */
const CLASS_NAME_REGEX = /(?:^|[-:])class(?:es)?(?=$|[-:A-Z])|Class(?:es)?(?=$|[-:A-Z])/u;

/** Reports a string that a class attribute assembles from parts, directly or through constants in the same file. */
export const NO_ASSEMBLED_CLASS_NAMES = defineRule({
	meta: {
		type: 'problem',
		docs: { description: 'Disallow class names assembled from parts of a string.' },
		messages: {
			assembled:
				'Write each class name in full and combine them with `cn` or `tv`. Tailwind CSS only finds names that appear whole in the source.',
		},
		schema: [],
	},
	create(context) {
		const walk = new ClassWalk(context);
		return isSvelteComponent(context.filename)
			? {
					// Several values mix text and expressions, as in `class="a {b}"`.
					'SvelteAttribute[key.name=/class/i][value.length>1]'(node: ESTree.Node) {
						walk.report(node);
					},
					'SvelteAttribute[key.name=/class/i][value.length=1] > SvelteMustacheTag > .expression'(
						node: ESTree.Expression,
					) {
						walk.visit(node);
					},
				}
			: {
					JSXAttribute({ name, value }) {
						if (value?.type !== 'JSXExpressionContainer') return;

						const label =
							name.type === 'JSXIdentifier'
								? name.name
								: `${name.namespace.name}:${name.name.name}`;
						if (CLASS_NAME_REGEX.test(label)) walk.visit(value.expression);
					},
					// `astro-eslint-parser` gives an attribute such as class=`a ${b}` a node of its own.
					'AstroTemplateLiteralAttribute[name.name=/class/i] > JSXExpressionContainer > TemplateLiteral'(
						node: ESTree.Node,
					) {
						if (node.type === 'TemplateLiteral') walk.visit(node);
					},
				};
	},
});

/** Follows the expressions that supply class names. Each string is reported once, whichever attributes read it. */
class ClassWalk {
	readonly #context: Context;
	readonly #bindings: BindingIndex;
	readonly #reported = new Set<ESTree.Node>();
	readonly #followed = new Set<Variable>();

	constructor(context: Context) {
		this.#context = context;
		this.#bindings = new BindingIndex(context.sourceCode);
	}

	visit(expression: ESTree.Expression | ESTree.JSXEmptyExpression) {
		if (expression.type === 'JSXEmptyExpression') return;

		const node = unwrap(expression);
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Other expressions supply no class name that the file spells, so `default` covers the rest.
		switch (node.type) {
			case 'TemplateLiteral':
				if (node.expressions.length > 0) this.report(node);
				break;
			case 'BinaryExpression':
				if (node.operator === '+') this.report(node);
				break;
			case 'CallExpression':
				this.#visitCall(node);
				break;
			case 'ConditionalExpression':
				this.visit(node.consequent);
				this.visit(node.alternate);
				break;
			case 'LogicalExpression':
				if (node.operator !== '&&') this.visit(node.left);
				this.visit(node.right);
				break;
			case 'ArrayExpression':
				for (const element of node.elements) {
					if (element !== null) this.#visitSpreadable(element);
				}
				break;
			case 'ObjectExpression':
				this.#visitObject(node);
				break;
			case 'ArrowFunctionExpression':
				if (node.body.type !== 'BlockStatement') this.visit(node.body);
				break;
			case 'Identifier':
				this.#visitConstant(node);
				break;
			default:
				break;
		}
	}

	#visitCall(call: ESTree.CallExpression) {
		const name = methodName(call.callee);
		if (name !== null && buildsString(name)) {
			this.report(call);
			return;
		}
		// A callee can be a local function or the result of `tv`, whose arguments also hold class names.
		if (call.callee.type !== 'Super') this.visit(call.callee);
		for (const argument of call.arguments) this.#visitSpreadable(argument);
	}

	#visitSpreadable(node: ESTree.Expression | ESTree.SpreadElement) {
		this.visit(node.type === 'SpreadElement' ? node.argument : node);
	}

	/** Visits computed keys, which `cn` reads as class names, and values, which `tv` reads as class names. */
	#visitObject({ properties }: ESTree.ObjectExpression) {
		for (const property of properties) {
			if (property.type === 'SpreadElement') {
				this.visit(property.argument);
				continue;
			}
			if (property.computed && property.key.type !== 'PrivateIdentifier') {
				this.visit(property.key);
			}
			this.visit(property.value);
		}
	}

	#visitConstant(identifier: ESTree.IdentifierReference) {
		const variable = this.#bindings.resolve(identifier);
		if (variable === null || this.#followed.has(variable)) return;
		this.#followed.add(variable);

		const init = firstConstInitializer(variable);
		if (init !== null) this.visit(init);
	}

	report(node: ESTree.Node) {
		if (this.#reported.has(node)) return;
		this.#reported.add(node);
		this.#context.report({ node, messageId: 'assembled' });
	}
}

/** Whether a method combines its receiver and arguments into one string. */
function buildsString(name: string) {
	switch (name) {
		case 'concat':
		case 'join':
			return true;
		default:
			return false;
	}
}
