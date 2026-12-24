import type { ESTree, Variable } from '@oxlint/plugins';

import { LocalValues } from '#ast/array-values.ts';
import { BindingIndex, constInitializer, unwrittenDefinition } from '#ast/bindings.ts';
import { functionOf, returnedValue } from '#ast/functions.ts';
import { methodTarget } from '#ast/known-arrays.ts';
import { negatedNumber } from '#ast/literals.ts';
import { hasOptionalLink } from '#ast/members.ts';
import { tokenKey } from '#ast/token-key.ts';

export class Operations {
	readonly #values: LocalValues;
	readonly #bindings: BindingIndex;
	readonly #inputs = new WeakMap<Variable, number | null>();
	readonly #helpers = new WeakMap<Variable, string | null>();
	readonly #reapplied = new WeakMap<ESTree.CallExpression, string>();

	constructor(bindings: BindingIndex) {
		this.#bindings = bindings;
		this.#values = new LocalValues(bindings);
	}

	identify(call: ESTree.CallExpression) {
		if (call.optional) return null;

		const operation = this.#operation(call);
		if (operation === null || operation === 'reapplied') return operation;

		let key = operation;
		for (const argument of call.arguments) {
			if (argument.type === 'SpreadElement') return null;

			const input = this.#input(argument);
			if (input === null) return null;
			key += `:${input}`;
		}
		return `${key}:${tokenKey(this.#bindings.sourceCode, call)}`;
	}

	#operation(call: ESTree.CallExpression) {
		const { callee } = call;
		if (callee.type === 'Identifier') {
			if (call.arguments.length === 0) return null;

			const variable = this.#bindings.resolve(callee);
			if (variable === null) return null;
			if (variable.scope.type === 'global' && variable.defs.length === 0) return 'global';

			const imported = variable.defs.find(definition => definition.type === 'ImportBinding');
			return typeof imported === 'undefined'
				? this.#local(variable)
				: `import@${imported.name.range[0]}`;
		}

		const target = methodTarget(callee);
		if (target === null || hasOptionalLink(call)) return null;

		const { name, object } = target;
		if (object.type === 'Identifier' && this.#global(object)) {
			return call.arguments.length === 0 ? null : 'global';
		}

		const noArguments = call.arguments.length === 0;
		if (noArguments) {
			const source = object.type === 'Identifier' ? this.#values.constant(object) : object;
			if (source?.type === 'CallExpression' && this.#reapplied.get(source) === name) {
				this.#reapplied.set(call, name);
				return 'reapplied';
			}
		}
		if (this.#values.shape(object) !== 'string') return null;

		const receiver = this.#input(object);
		if (receiver === null) return null;
		if (noArguments) this.#reapplied.set(call, name);
		return `receiver:${receiver}`;
	}

	#local(variable: Variable) {
		const cached = this.#helpers.get(variable);
		if (typeof cached !== 'undefined') return cached;

		const key = this.#helperKey(variable);
		this.#helpers.set(variable, key);
		return key;
	}

	#helperKey(variable: Variable) {
		const definition = unwrittenDefinition(variable);
		if (definition === null) return null;

		const value =
			definition.type === 'FunctionName' ? definition.node : constInitializer(definition);
		if (value === null) return null;

		const fn = functionOf(value);
		if (fn === null || fn.async || fn.generator || fn.body === null) return null;

		const names = new Set<string>();
		for (const param of fn.params) {
			if (param.type !== 'Identifier') return null;
			names.add(param.name);
		}

		const result = fn.body.type === 'BlockStatement' ? returnedValue(fn.body) : fn.body;
		return result !== null && this.#usesOnlyParameters(result, names)
			? `fn@${fn.range[0]}`
			: null;
	}

	/** Skip local helpers with visible effects, captures or explicit allocations. */
	#usesOnlyParameters(node: ESTree.Expression, names: ReadonlySet<string>): boolean {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Reject effects, captures, allocations and arbitrary property reads.
		switch (node.type) {
			case 'Identifier':
				return names.has(node.name);
			case 'Literal':
				return !('regex' in node);
			case 'UnaryExpression':
				return node.operator !== 'delete' && this.#usesOnlyParameters(node.argument, names);
			case 'BinaryExpression':
				return (
					node.left.type !== 'PrivateIdentifier' &&
					node.operator !== 'in' &&
					node.operator !== 'instanceof' &&
					this.#usesOnlyParameters(node.left, names) &&
					this.#usesOnlyParameters(node.right, names)
				);
			case 'LogicalExpression':
				return (
					this.#usesOnlyParameters(node.left, names) &&
					this.#usesOnlyParameters(node.right, names)
				);
			case 'ConditionalExpression':
				return (
					this.#usesOnlyParameters(node.test, names) &&
					this.#usesOnlyParameters(node.consequent, names) &&
					this.#usesOnlyParameters(node.alternate, names)
				);
			case 'CallExpression': {
				const target = methodTarget(node.callee);
				return (
					target?.object.type === 'Identifier' &&
					names.has(target.object.name) &&
					this.#values.shape(target.object) === 'string' &&
					node.arguments.every(
						arg => arg.type !== 'SpreadElement' && this.#usesOnlyParameters(arg, names),
					)
				);
			}
			default:
				return false;
		}
	}

	#global(node: ESTree.IdentifierReference) {
		const variable = this.#bindings.resolve(node);
		return (
			variable === null || (variable.scope.type === 'global' && variable.defs.length === 0)
		);
	}

	#input(node: ESTree.Expression) {
		if (node.type === 'Literal' && !('regex' in node)) return 'literal';
		if (negatedNumber(node) !== null) return 'literal';
		if (node.type !== 'Identifier') return null;

		const variable = this.#bindings.resolve(node);
		if (variable === null) return null;

		let start = this.#inputs.get(variable);
		if (typeof start === 'undefined') {
			start = this.#inputStart(variable, node);
			this.#inputs.set(variable, start);
		}

		const [position] = node.range;
		return start === null || start > position ? null : `@${start}`;
	}

	#inputStart(variable: Variable, node: ESTree.IdentifierReference) {
		const definition = unwrittenDefinition(variable);
		if (definition === null) return null;

		const { name } = definition;
		const [start] = name.range;
		const annotation = name.typeAnnotation ?? null;
		if (annotation !== null && isScalarType(annotation.typeAnnotation)) return start;
		if (this.#values.shape(node) === 'string') return start;

		const init = this.#values.constant(node);
		return init?.type === 'Literal' && !('regex' in init) ? start : null;
	}
}

function isScalarType(type: ESTree.TSType) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- String aliases are resolved separately.
	switch (type.type) {
		case 'TSBooleanKeyword':
		case 'TSNumberKeyword':
			return true;
		default:
			return false;
	}
}
