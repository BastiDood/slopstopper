import type { Context, ESTree, Range, SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { type DecisionIndex, holdsStatements } from '#ast/decisions.ts';
import { indentation } from '#ast/layout.ts';
import { splitLeading } from '#ast/logical-operands.ts';
import { dropsComment } from '#ast/ranges.ts';
import { typeServicesOf, typeAtLocation } from '#type-services.ts';

const JAVASCRIPT_EXTENSION_REGEX = /\.[cm]?jsx?$/u;
const TYPESCRIPT_EXTENSION_REGEX = /\.[cm]?tsx?$/u;

interface Branches {
	declarations: string[];
	yes: string[];
	no: string[];
}

/** Only whole statements can move. A repeated region means several checks share an expression. */
export function rewrite(
	{ sourceCode, filename }: Context,
	decisions: DecisionIndex,
	regions: ESTree.Node[],
	condition: ESTree.Expression,
) {
	if (condition.type !== 'Identifier' || !decisions.isStable(condition)) return null;

	const [first, ...rest] = regions;
	const last = rest.at(-1);
	if (
		typeof first === 'undefined' ||
		typeof last === 'undefined' ||
		first.parent === null ||
		!holdsStatements(first.parent)
	) {
		return null;
	}

	const range: Range = [first.range[0], last.range[1]];
	if (dropsComment(sourceCode, { range, kept: [] })) return null;

	const branches: Branches = { declarations: [], yes: [], no: [] };
	const { name } = condition;
	let previousEnd = -1;
	for (const region of regions) {
		if (
			region.parent !== first.parent ||
			region.range[0] < previousEnd ||
			region.type !== first.type
		) {
			return null;
		}
		[, previousEnd] = region.range;
		if (region.type === 'IfStatement') {
			if (!appendGuard(sourceCode, region, name, branches)) return null;
			continue;
		}

		if (!appendStatement({ sourceCode, filename, name, branches }, region)) return null;
	}

	const { declarations, yes, no } = branches;
	if (no.length > 0 && no.length !== yes.length) return null;

	const test =
		no.length === 0 && first.type !== 'IfStatement' ? presenceTest(decisions, condition) : name;
	const indent = indentation(sourceCode, first);
	let statement = `if (${test}) ${block(indent, yes)}`;
	if (no.length > 0) statement += ` else ${block(indent, no)}`;
	return { range, text: [...declarations, statement].join(`\n${indent}`) };
}

/** Use the full optional-chain check unless the receiver excludes one sentinel. */
function presenceTest({ bindings }: DecisionIndex, receiver: ESTree.IdentifierReference) {
	const { name } = receiver;
	const defined = `typeof ${name} !== 'undefined'`;
	const nonNull = `${name} !== null`;
	const services = typeServicesOf(bindings.sourceCode);
	if (services !== null) {
		const type = typeAtLocation(services, receiver);
		if (type !== null) {
			const { checker } = services;
			if (!checker.isTypeAssignableTo(checker.getNullType(), type)) return defined;
			if (!checker.isTypeAssignableTo(checker.getUndefinedType(), type)) return nonNull;
		}
	}

	const definition = bindings.onlyDefinition(receiver);
	return definition?.type === 'Parameter' &&
		definition.name.typeAnnotation?.typeAnnotation.type === 'TSTypeLiteral'
		? defined
		: `${nonNull} && ${defined}`;
}

interface Group {
	sourceCode: SourceCode;
	filename: string;
	name: string;
	branches: Branches;
}

function appendStatement(group: Group, region: ESTree.Node) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only standalone statements are editable.
	switch (region.type) {
		case 'VariableDeclaration': {
			if (region.kind !== 'const') return false;

			const declaration = onlyElement(region.declarations);
			if (declaration?.id.type !== 'Identifier' || declaration.init === null) return false;

			const { id, init } = declaration;
			const variable = onlyElement(group.sourceCode.getDeclaredVariables(declaration));
			if (
				variable === null ||
				variable.references.some(
					({ init, identifier }) => !init && identifier.range[0] < region.range[1],
				)
			) {
				return false;
			}

			const annotation = annotationOf(group, id, init);
			if (annotation === null) return false;
			group.branches.declarations.push(`let ${id.name}${annotation};`);
			return appendValue(group, init, id.name);
		}
		case 'ExpressionStatement': {
			const { expression } = region;
			return expression.type === 'AssignmentExpression'
				? expression.operator === '=' &&
						expression.left.type === 'Identifier' &&
						expression.right.type === 'ConditionalExpression' &&
						appendValue(group, expression.right, expression.left.name)
				: expression.type === 'ChainExpression' &&
						expression.expression.type === 'CallExpression' &&
						appendValue(group, expression, null);
		}
		default:
			return false;
	}
}

function appendValue(
	{ sourceCode, name, branches }: Group,
	value: ESTree.Expression,
	target: string | null,
) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Other initializers require a manual rewrite.
	switch (value.type) {
		case 'ConditionalExpression': {
			if (target === null) return false;

			const { test, consequent, alternate } = value;
			const inverted = test.type === 'UnaryExpression' && test.operator === '!';
			const flag = inverted ? test.argument : test;
			if (flag.type !== 'Identifier' || flag.name !== name) return false;

			const yes = assign(sourceCode, target, consequent);
			const no = assign(sourceCode, target, alternate);

			if (inverted) {
				branches.yes.push(no);
				branches.no.push(yes);
			} else {
				branches.yes.push(yes);
				branches.no.push(no);
			}
			return true;
		}
		case 'ChainExpression': {
			const text = sourceCode.getText(value);
			if (!text.startsWith(`${name}?.`)) return false;

			const rest = text.slice(name.length + 2).trimStart();
			if (rest.startsWith('<')) return false;

			const direct =
				rest.startsWith('[') || rest.startsWith('(') ? name + rest : `${name}.${rest}`;

			if (target === null) branches.yes.push(`${direct};`);
			else if (rest === target) branches.yes.push(`({ ${target} } = ${name});`);
			else branches.yes.push(`${target} = ${direct};`);
			return true;
		}
		default:
			return false;
	}
}

function assign(sourceCode: SourceCode, target: string, value: ESTree.Expression) {
	const text = sourceCode.getText(value);
	return value.type === 'SequenceExpression' ? `${target} = (${text});` : `${target} = ${text};`;
}

function annotationOf(
	{ sourceCode, filename, name }: Group,
	{ typeAnnotation }: ESTree.BindingIdentifier,
	value: ESTree.Expression,
) {
	const explicit = typeAnnotation ?? null;
	if (explicit !== null) return sourceCode.getText(explicit);
	if (JAVASCRIPT_EXTENSION_REGEX.test(filename)) return '';
	if (!TYPESCRIPT_EXTENSION_REGEX.test(filename)) return null;

	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only simple literal branches and static property reads supply a type.
	switch (value.type) {
		case 'ConditionalExpression': {
			const { consequent, alternate } = value;
			if (
				consequent.type !== 'Literal' ||
				alternate.type !== 'Literal' ||
				typeof consequent.value !== typeof alternate.value
			) {
				return null;
			}

			const type = typeof consequent.value;
			return type === 'object' ? null : `: ${type}`;
		}
		case 'ChainExpression': {
			const { expression } = value;
			return expression.type === 'MemberExpression' &&
				!expression.computed &&
				expression.property.type === 'Identifier' &&
				expression.object.type === 'Identifier'
				? `: NonNullable<typeof ${name}>['${expression.property.name}'] | undefined`
				: null;
		}
		default:
			return null;
	}
}

function appendGuard(
	sourceCode: SourceCode,
	{ test, consequent, alternate }: ESTree.IfStatement,
	name: string,
	{ yes }: Branches,
) {
	if (alternate !== null) return false;

	const text = sourceCode.getText(consequent);
	let body: string;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Do not relocate declarations or control transfers.
	switch (consequent.type) {
		case 'BlockStatement':
			body = text;
			break;
		case 'ExpressionStatement':
			body = text.endsWith(';') ? text : `${text};`;
			break;
		default:
			return false;
	}

	if (test.type === 'Identifier' && test.name === name) {
		yes.push(body);
		return true;
	}
	if (test.type !== 'LogicalExpression' || test.operator !== '&&') return false;

	const split = splitLeading(sourceCode, test);
	if (split?.leading.type !== 'Identifier' || split.leading.name !== name) {
		return false;
	}
	yes.push(`if (${split.text}) ${body}`);
	return true;
}

function block(indent: string, lines: string[]) {
	const newline = `\n${indent}\t`;
	return `{${newline}${lines.join(newline)}\n${indent}}`;
}
