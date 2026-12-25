import {
	type Context,
	defineRule,
	type ESTree,
	type Scope,
	type SourceCode,
	type Variable,
} from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { constInitializer, isExportedVariable } from '#ast/bindings.ts';
import {
	isConstantCase,
	isFreeName,
	isScalarConstant,
	toConstantCase,
	topLevelScope,
} from '#ast/constants.ts';
import { unwrap } from '#ast/discriminant.ts';
import { renameFixes } from '#ast/rename.ts';

/** Reports a private module constant with a fixed value whose name is not in `SCREAMING_CASE`. */
export const REQUIRE_CONSTANT_CASE = defineRule({
	meta: {
		type: 'suggestion',
		fixable: 'code',
		docs: { description: 'Require `SCREAMING_CASE` for module constants with a fixed value.' },
		messages: {
			rename: 'Rename `{{name}}` to `{{target}}`. The source fixes its value, so its name should mark it as a constant.',
		},
		schema: [],
	},
	create(context) {
		return {
			Program() {
				const scope = topLevelScope(context.sourceCode);
				if (scope === null) return;
				for (const variable of scope.variables) checkVariable(context, scope, variable);
			},
		};
	},
});

function checkVariable(context: Context, scope: Scope, variable: Variable) {
	const { name, references } = variable;
	const definition = onlyElement(variable.defs);
	const id = onlyElement(variable.identifiers);
	if (definition === null || id === null || isConstantCase(name)) return;

	const init = constInitializer(definition);
	if (
		init === null ||
		definition.parent?.parent?.type !== 'Program' ||
		!isConstant(context.sourceCode, init) ||
		isExportedVariable(variable)
	) {
		return;
	}

	const target = toConstantCase(name);
	const fixes =
		isConstantCase(target) && isFreeName(scope, references, target)
			? renameFixes(context.sourceCode, variable, { id, start: id.range[0], target })
			: null;
	const diagnostic = { node: id, messageId: 'rename', data: { name, target } } as const;
	if (fixes === null) context.report(diagnostic);
	else context.report({ ...diagnostic, fix: () => fixes });
}

/** Whether the source alone spells a value: a scalar constant, or an object or array literal that holds only constants. */
function isConstant(sourceCode: SourceCode, expression: ESTree.Expression): boolean {
	const node = unwrap(expression);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only literals can hold other constants, so `default` covers the rest.
	switch (node.type) {
		case 'ObjectExpression':
			return node.properties.every(
				property =>
					property.type === 'Property' &&
					!property.computed &&
					isConstant(sourceCode, property.value),
			);
		case 'ArrayExpression':
			return node.elements.every(
				element =>
					element !== null &&
					element.type !== 'SpreadElement' &&
					isConstant(sourceCode, element),
			);
		default:
			return isScalarConstant(sourceCode, node);
	}
}
