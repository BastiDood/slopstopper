import type { Definition, ESTree, SourceCode, Variable } from '@oxlint/plugins';

import { BindingIndex, unwrittenDefinition } from '#ast/bindings.ts';
import { thisOwner } from '#ast/classes.ts';
import { memberKey, staticKey, unwrap } from '#ast/discriminant.ts';

/** A static access path. */
export interface Path {
	/** The parameter, the declarator, or the class body whose instance is `this`. */
	readonly root: ESTree.Node;
	/** The static keys of the properties that lead from the root to the value. */
	readonly keys: readonly string[];
}

/** Resolves reads to access paths. A destructured or aliased binding has the path of the value that it reads. */
export class PathIndex {
	readonly bindings: BindingIndex;
	readonly #variables = new Map<Variable, Path | null>();

	constructor(sourceCode: SourceCode) {
		this.bindings = new BindingIndex(sourceCode);
	}

	/** Absent for a binding that is written again and for any computed or called expression. */
	of(expression: ESTree.Expression): Path | null {
		const node = unwrap(expression);
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only references have an access path.
		switch (node.type) {
			case 'Identifier': {
				const variable = this.bindings.resolve(node);
				return variable === null ? null : this.#ofVariable(variable);
			}
			case 'ThisExpression': {
				const owner = thisOwner(node);
				return owner === null || owner.isStatic ? null : { root: owner.body, keys: [] };
			}
			case 'MemberExpression': {
				if (node.object.type === 'Super') return null;

				const key = memberKey(node);
				if (key === null) return null;

				const base = this.of(node.object);
				return base === null ? null : { root: base.root, keys: [...base.keys, key] };
			}
			default:
				return null;
		}
	}

	#ofVariable(variable: Variable) {
		const known = this.#variables.get(variable);
		if (typeof known !== 'undefined') return known;

		// An initializer that reads its own binding ends here.
		this.#variables.set(variable, null);
		const definition = unwrittenDefinition(variable);
		const path = definition === null ? null : this.#ofDefinition(definition);
		this.#variables.set(variable, path);
		return path;
	}

	#ofDefinition({ type, name, node }: Definition): Path | null {
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only parameters and variables hold a narrowable value.
		switch (type) {
			case 'Parameter':
				if (!('params' in node)) return null;
				for (const root of node.params) {
					const keys = patternKeys(root, name);
					if (keys !== null) return { root, keys };
				}
				return null;
			case 'Variable': {
				if (node.type !== 'VariableDeclarator') return null;

				const keys = patternKeys(node.id, name);
				if (keys === null) return null;

				const base = node.init === null ? null : this.of(node.init);
				return base === null
					? { root: node, keys }
					: { root: base.root, keys: [...base.keys, ...keys] };
			}
			default:
				return null;
		}
	}
}

export function isSamePath(a: Path | null, b: Path) {
	return a?.keys.length === b.keys.length && isPrefix(a, b);
}

/** Whether a write to the first path replaces the value of the second one. */
export function isPrefix({ root, keys }: Path, path: Path) {
	return root === path.root && keys.every((key, index) => key === path.keys[index]);
}

/** The keys that a pattern reads to bind a name. A default changes the value, so it has none. */
function patternKeys(pattern: ESTree.Node, name: ESTree.Node): readonly string[] | null {
	if (pattern === name) return [];
	if (pattern.type !== 'ObjectPattern') return null;

	for (const property of pattern.properties) {
		if (property.type === 'RestElement') continue;

		const rest = patternKeys(property.value, name);
		if (rest === null) continue;

		const key = staticKey(property.key, property.computed);
		return key === null ? null : [key, ...rest];
	}
	return null;
}
