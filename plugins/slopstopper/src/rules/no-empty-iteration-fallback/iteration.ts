import type { Context, ESTree, SourceCode, Suggestion } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { readsOf, findVariable, firstConstInitializer, isExportedVariable } from '#ast/bindings.ts';
import { unwrap } from '#ast/discriminant.ts';
import { messageLabel } from '#ast/labels.ts';
import { isEmptyArray } from '#ast/literals.ts';
import type { OperandClaims } from '#ast/logical-operands.ts';
import {
	typeServicesOf,
	typeAtLocation,
	isNeverOrTopType,
	type TypeServices,
} from '#type-services.ts';

import { guardTarget, optionalSource } from './optional.ts';

interface FlatMapReturn {
	readonly flatMap: ESTree.Expression;
}

type Consumer =
	| 'solid'
	| 'svelte'
	| 'iterationFallback'
	| 'destructure'
	| 'defaultPattern'
	| FlatMapReturn;

/** Trace only expressions whose value reaches the consumer. A comparison or call argument cannot supply its own fallback to the loop. */
export class IterationChecker {
	readonly #context: Context;
	readonly #claims: OperandClaims | undefined;
	readonly #services: TypeServices | null;
	readonly #reported = new WeakSet<ESTree.Node>();

	constructor(context: Context, claims?: OperandClaims) {
		this.#context = context;
		this.#claims = claims;
		this.#services = typeServicesOf(context.sourceCode);
	}

	check(input: ESTree.Expression, consumer: Consumer) {
		const services = this.#services;
		const source = this.#resolve(input, consumer, true);
		if (this.#visit(consumer, source, null) || typeof consumer === 'object') return;
		switch (consumer) {
			case 'solid':
			case 'svelte': {
				const optional = optionalSource(services, input);
				if (optional !== null) {
					this.#report(consumer, input, optional === input ? source : optional);
				} else if (services === null && input !== source) {
					const alias = optionalSource(services, source);
					if (alias !== null) this.#report(consumer, input, alias);
				}
				break;
			}
			case 'defaultPattern':
			case 'destructure':
			case 'iterationFallback':
				break;
		}
	}

	#visit(
		consumer: Consumer,
		expression: ESTree.Expression,
		choice: ESTree.LogicalExpression | ESTree.ConditionalExpression | null,
	): boolean {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only the result branches can pass an empty literal through.
		switch (expression.type) {
			case 'AwaitExpression':
				return this.#visit(consumer, this.#resolve(expression.argument, consumer), choice);
			case 'LogicalExpression': {
				// Only a falsy left operand can pass through `&&`, and arrays are truthy.
				const left =
					expression.operator !== '&&' &&
					this.#visit(consumer, this.#resolve(expression.left, consumer), null);
				const right = this.#visit(
					consumer,
					this.#resolve(expression.right, consumer),
					expression,
				);
				if (left || right) this.#claims?.iteration.add(expression);
				return left || right;
			}
			case 'ConditionalExpression': {
				const consequent = this.#visit(
					consumer,
					this.#resolve(expression.consequent, consumer),
					expression,
				);
				const alternate = this.#visit(
					consumer,
					this.#resolve(expression.alternate, consumer),
					expression,
				);
				if (consequent || alternate) this.#claims?.iteration.add(expression);
				return consequent || alternate;
			}
			default:
				if (!isEmptyArray(expression)) return false;
				if (choice !== null) {
					this.#report(
						consumer,
						choice,
						choice.type === 'LogicalExpression' ? choice.left : choice.test,
					);
				} else if (typeof consumer === 'object' || consumer === 'defaultPattern') {
					this.#report(consumer, expression, expression);
				} else {
					return false;
				}
				return true;
		}
	}

	#report(consumer: Consumer, node: ESTree.Expression, value: ESTree.Expression) {
		const key = typeof consumer === 'object' ? consumer.flatMap : node;
		if (this.#reported.has(key)) return;
		this.#reported.add(key);

		const context = this.#context;
		const { sourceCode } = context;
		const services = this.#services;
		context.report({
			node,
			suggest:
				consumer === 'iterationFallback' && services !== null
					? loopGuard(sourceCode, services, node)
					: null,
			messageId: typeof consumer === 'object' ? 'flatMapFallback' : consumer,
			data: {
				fallback: messageLabel(sourceCode.getText(node)),
				value: guardTarget(sourceCode, services, value),
			},
		});
	}

	/** Only follow a sole, later read. This also stops cycles and excludes mutated placeholder arrays. */
	#resolve(expression: ESTree.Expression, consumer: Consumer, root = false) {
		const { filename, sourceCode } = this.#context;
		let current = unwrap(expression);
		while (true) {
			if (
				consumer === 'svelte' &&
				current.type === 'CallExpression' &&
				current.callee.type === 'Identifier' &&
				current.callee.name === '$derived'
			) {
				const argument = onlyElement(current.arguments);
				if (argument === null || argument.type === 'SpreadElement') break;
				current = unwrap(argument);
				continue;
			}
			if (current.type !== 'Identifier' || filename.endsWith('.astro')) break;

			// The Svelte parser puts the collection read outside the scope of the each binding.
			const scope = sourceCode.getScope(current);
			const owner =
				root && consumer === 'svelte' && current === expression && scope.upper !== null
					? scope.upper
					: scope;
			const variable = findVariable(owner, current.name);
			if (
				variable === null ||
				variable.references.length > 2 ||
				isExportedVariable(variable)
			) {
				break;
			}

			const init = firstConstInitializer(variable);
			if (init === null || init.range[1] > current.range[0]) break;

			const read = onlyElement(readsOf(variable));
			if (read === null || read.identifier !== current || !read.isReadOnly()) break;
			current = unwrap(init);
		}
		return current;
	}
}

/** Suggest a guard only for a local name in a standalone loop. Leave scopes, comments and receiver evaluation intact. */
function loopGuard(sourceCode: SourceCode, services: TypeServices, node: ESTree.Expression) {
	if (
		node.type !== 'LogicalExpression' ||
		node.operator !== '??' ||
		node.left.type !== 'Identifier' ||
		!isEmptyArray(node.right)
	) {
		return null;
	}

	const { parent: loop, left } = node;
	if (
		loop.type !== 'ForOfStatement' ||
		loop.await ||
		loop.right !== node ||
		loop.left.type !== 'VariableDeclaration'
	) {
		return null;
	}
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Preserve labels and avoid dangling branches.
	switch (loop.parent.type) {
		case 'Program':
		case 'BlockStatement':
			break;
		default:
			return null;
	}

	const declaration = onlyElement(loop.left.declarations);
	const { length: comments } = sourceCode.getCommentsInside(node);
	if (
		declaration?.id.type !== 'Identifier' ||
		declaration.id.name === left.name ||
		comments > 0
	) {
		return null;
	}

	const variable = findVariable(sourceCode.getScope(left), left.name);
	if (variable === null || variable.defs.length === 0) return null;

	const { checker } = services;
	if (checker.isTypeAssignableTo(checker.getNullType(), checker.getStringType())) return null;

	const type = typeAtLocation(services, left);
	if (type === null || isNeverOrTopType(checker, type) || !type.isUnion()) return null;

	const nullable = checker.isTypeAssignableTo(checker.getNullType(), type);
	const optional = checker.isTypeAssignableTo(checker.getUndefinedType(), type);
	if (!nullable && !optional) return null;

	const name = sourceCode.getText(left);
	const defined = `typeof ${name} !== 'undefined'`;
	const present = nullable ? `${defined} && ${name} !== null` : defined;
	const condition = optional ? present : `${name} !== null`;
	return [
		{
			messageId: 'guardLoop',
			fix: fixer => [
				fixer.insertTextBefore(loop, `if (${condition}) { `),
				fixer.replaceText(node, name),
				fixer.insertTextAfter(loop, ' }'),
			],
		},
	] satisfies Suggestion[];
}
