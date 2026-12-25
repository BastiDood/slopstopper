import type { ESTree, Fix, Range, SourceCode, Variable } from '@oxlint/plugins';

import { dropsComment } from '#ast/ranges.ts';

interface Rename {
	/** The identifier in the declaration. */
	readonly id: ESTree.BindingIdentifier;
	/** The first offset to replace, which can precede `id` to drop a property key such as `key:` in `{ key: id }`. */
	readonly start: number;
	readonly target: string;
}

/**
 * The edits that rename a variable at its declaration and at every reference, or `null` when an edit would drop a
 * comment, leave a JSDoc tag stale, or touch a position that cannot take a plain identifier. The caller checks that
 * `target` is free in every scope that refers to the variable.
 */
export function renameFixes(
	sourceCode: SourceCode,
	{ name, references, scope }: Variable,
	{ id, start, target }: Rename,
) {
	const token = sourceCode.getFirstToken(id);
	if (token === null) return null;

	const range: Range = [start, token.range[1]];
	if (dropsComment(sourceCode, { range, kept: [] })) return null;

	// The scope manager does not include references in JSDoc tags.
	for (const comment of sourceCode.getCommentsInside(scope.block)) {
		if (
			comment.type === 'Block' &&
			comment.value.startsWith('*') &&
			comment.value.includes('@') &&
			(comment.value.includes(name) || comment.value.includes(target))
		) {
			return null;
		}
	}

	const fixes: Fix[] = [{ range, text: target }];
	const seen = new Set<number>([id.range[0]]);
	for (const { identifier } of references) {
		const { range, parent } = identifier;
		if (seen.has(range[0])) continue;
		seen.add(range[0]);
		if (
			sourceCode.getText(identifier) !== name ||
			parent.type.startsWith('Svelte') ||
			(parent.type.startsWith('JSX') && parent.type !== 'JSXExpressionContainer')
		) {
			return null;
		}

		const owner =
			parent.type === 'AssignmentPattern' && parent.left === identifier
				? parent.parent
				: parent;
		const shorthand =
			owner.type === 'Property' &&
			owner.shorthand &&
			(owner.value === identifier || owner.value === parent);
		if (shorthand && name === '__proto__') return null;
		if (
			parent.type === 'ForOfStatement' &&
			parent.left === identifier &&
			target === 'async' &&
			!parent.await
		) {
			return null;
		}
		fixes.push({ range, text: shorthand ? `${name}: ${target}` : target });
	}
	return fixes;
}
