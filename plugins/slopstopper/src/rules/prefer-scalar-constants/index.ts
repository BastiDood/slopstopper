import {
	type Context,
	defineRule,
	type ESTree,
	type Fix,
	type Scope,
	type SourceCode,
	type Variable,
} from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { constInitializer, identifierAnnotation, isExportedVariable } from '#ast/bindings.ts';
import {
	isConstantCase,
	isFreeName,
	isScalarConstant,
	toConstantCase,
	topLevelScope,
} from '#ast/constants.ts';
import { unwrap } from '#ast/discriminant.ts';
import { propertyName } from '#ast/property-keys.ts';
import { isWithin } from '#ast/ranges.ts';

/** Reports a module constant object of scalars that no code in the file uses as a whole. */
export const PREFER_SCALAR_CONSTANTS = defineRule({
	meta: {
		type: 'suggestion',
		fixable: 'code',
		hasSuggestions: true,
		docs: { description: 'Prefer scalar constants over an object that only groups them.' },
		messages: {
			split: 'Split `{{name}}` into scalar constants such as `{{example}}`. The file only reads its fields, so the object is an unnecessary allocation.',
			exported:
				'Split `{{name}}` into scalar constants such as `{{example}}`. Suppress this diagnostic only if an importer uses the object as a whole.',
			rewrite: 'Split `{{name}}` into scalar constants. Update every importer.',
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
	const { sourceCode } = context;
	const definition = onlyElement(variable.defs);
	const id = onlyElement(variable.identifiers);
	if (definition === null || id === null) return;

	const init = constInitializer(definition);
	if (init === null) return;

	const { parent: declaration } = definition;
	const { name } = variable;
	const object = unwrap(init);
	if (object.type !== 'ObjectExpression') return;

	const exported = isExportedVariable(variable);
	const reads = fieldReads(variable);
	if (reads === null || (reads.length === 0 && !exported)) return;

	const fields = scalarFields(sourceCode, object);
	if (fields === null || !reads.every(({ field }) => fields.has(field))) return;

	const constants = new Map<string, Constant>();
	for (const [field, value] of fields) {
		constants.set(field, {
			name: toConstantCase(`${name}_${field}`),
			text: sourceCode.getText(value),
		});
	}

	const [example] = constants.values();
	if (typeof example === 'undefined') return;

	const diagnostic = {
		node: id,
		messageId: exported ? 'exported' : 'split',
		data: { name, example: example.name },
	} as const;
	const fixes =
		declaration?.type === 'VariableDeclaration' &&
		identifierAnnotation(id) === null &&
		canSplit(sourceCode, scope, { variable, init, declaration, constants })
			? splitFixes(declaration, constants, reads)
			: null;
	if (fixes === null) {
		context.report(diagnostic);
	} else if (exported) {
		context.report({
			...diagnostic,
			suggest: [{ messageId: 'rewrite', data: { name }, fix: () => fixes }],
		});
	} else {
		context.report({ ...diagnostic, fix: () => fixes });
	}
}

/** The reads of static fields, or `null` when a reference uses the object as a whole or changes it. */
function fieldReads({ references }: Variable) {
	const reads: Read[] = [];
	for (const { identifier, init } of references) {
		if (init || isExportSpecifier(identifier)) continue;

		const { parent } = identifier;
		if (parent.type !== 'MemberExpression' || parent.object !== identifier) return null;
		if (parent.property.type === 'PrivateIdentifier' || isChanged(parent)) return null;

		const field = propertyName(parent.property, parent.computed);
		if (field === null) return null;
		reads.push({ member: parent, field });
	}
	return reads;
}

/** The value of each field of an object literal, or `null` when a field is no scalar constant. */
function scalarFields(sourceCode: SourceCode, { properties }: ESTree.ObjectExpression) {
	const fields = new Map<string, ESTree.Expression>();
	for (const property of properties) {
		if (property.type === 'SpreadElement') return null;

		const { key, computed, value } = property;
		const field = propertyName(key, computed);
		if (
			field === null ||
			field === '__proto__' ||
			fields.has(field) ||
			!isScalarConstant(sourceCode, value)
		) {
			return null;
		}
		fields.set(field, value);
	}
	return fields;
}

/** Whether a member is assigned, updated, deleted, or bound by a destructuring pattern. */
function isChanged(member: ESTree.MemberExpression) {
	const { parent } = member;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Every other parent reads the member, so `default` covers the rest.
	switch (parent.type) {
		case 'AssignmentExpression':
		case 'AssignmentPattern':
		case 'ForInStatement':
		case 'ForOfStatement':
			return parent.left === member;
		case 'UpdateExpression':
		case 'ArrayPattern':
		case 'RestElement':
			return true;
		case 'UnaryExpression':
			return parent.operator === 'delete';
		case 'Property':
			return parent.parent.type === 'ObjectPattern';
		default:
			return false;
	}
}

/** Whether a rewrite keeps every type check and comment and gives each constant a free name. */
function canSplit(
	sourceCode: SourceCode,
	scope: Scope,
	{ variable: { name, references }, init, declaration, constants }: Split,
) {
	if (declaration.declarations.length !== 1) return false;
	if (init.type !== 'ObjectExpression' && !isConstAssertion(init)) return false;
	if (references.some(({ identifier }) => isExportSpecifier(identifier))) return false;

	// Every comment that names the object would become stale.
	const comments = sourceCode.getAllComments();
	if (
		comments.some(
			({ value, range }) => value.includes(name) || isWithin(range, declaration.range),
		)
	) {
		return false;
	}

	const names = new Set<string>();
	for (const { name } of constants.values()) {
		if (!isConstantCase(name) || !isFreeName(scope, references, name)) return false;
		names.add(name);
	}
	return names.size === constants.size;
}

function isExportSpecifier({ parent }: ESTree.Node) {
	return parent?.type === 'ExportSpecifier';
}

/** Whether an expression is `{ ... } as const`, which adds nothing to a scalar constant. */
function isConstAssertion(node: ESTree.Expression) {
	return (
		node.type === 'TSAsExpression' &&
		node.expression.type === 'ObjectExpression' &&
		node.typeAnnotation.type === 'TSTypeReference' &&
		node.typeAnnotation.typeName.type === 'Identifier' &&
		node.typeAnnotation.typeName.name === 'const'
	);
}

function splitFixes(
	{ range, parent }: ESTree.VariableDeclaration,
	constants: ReadonlyMap<string, Constant>,
	reads: readonly Read[],
) {
	const separator = parent.type === 'ExportNamedDeclaration' ? '\nexport ' : '\n';
	const text = constants
		.values()
		.map(({ name, text }) => `const ${name} = ${text};`)
		.toArray()
		.join(separator);
	const fixes: Fix[] = [{ range, text }];
	for (const { member, field } of reads) {
		const constant = constants.get(field);
		if (typeof constant !== 'undefined') {
			fixes.push({ range: member.range, text: constant.name });
		}
	}
	return fixes;
}

interface Constant {
	readonly name: string;
	readonly text: string;
}

interface Read {
	readonly member: ESTree.MemberExpression;
	readonly field: string;
}

interface Split {
	readonly variable: Variable;
	readonly init: ESTree.Expression;
	readonly declaration: ESTree.VariableDeclaration;
	readonly constants: ReadonlyMap<string, Constant>;
}
