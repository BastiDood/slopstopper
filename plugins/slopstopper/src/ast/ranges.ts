import type { ESTree, Range, SourceCode } from '@oxlint/plugins';

import { assertDefined } from '#assert.ts';

/** The range that a rewrite replaces and the ranges inside it whose text the rewrite keeps. */
interface Replaced {
	range: Range;
	kept: readonly Range[];
}

/** Whether a comment inside the replaced range lies outside every kept range, so that the rewrite would drop it. */
export function dropsComment(sourceCode: SourceCode, { range, kept }: Replaced) {
	const comments = sourceCode.getAllComments();
	const [start, end] = range;
	for (let index = firstFrom(comments, start); index < comments.length; ++index) {
		const { range } = assertDefined(comments[index]);
		if (range[0] >= end) return false;
		if (range[1] <= end && !isWithinAny(range, kept)) return true;
	}
	return false;
}

/** The nodes that lie within a range. Expects the nodes in source order, as a visitor enters them. */
export function* nodesWithin<T extends ESTree.Node>(nodes: readonly T[], [start, end]: Range) {
	for (let index = firstFrom(nodes, start); index < nodes.length; ++index) {
		const node = assertDefined(nodes[index]);
		const [first, last] = node.range;
		if (first >= end) return;
		if (last <= end) yield node;
	}
}

/** The index of the first item that starts at or after `offset`. Expects the items in source order. */
function firstFrom(items: readonly { readonly range: Range }[], offset: number) {
	let low = 0;
	let high = items.length;
	while (low < high) {
		const middle = Math.floor((low + high) / 2);
		const { range } = assertDefined(items[middle]);
		if (range[0] < offset) low = middle + 1;
		else high = middle;
	}
	return low;
}

function isWithinAny(range: Range, ranges: readonly Range[]) {
	return ranges.some(outer => isWithin(range, outer));
}

/** Whether the `inner` range lies within the `outer` range. */
export function isWithin(inner: Range, outer: Range) {
	return outer[0] <= inner[0] && inner[1] <= outer[1];
}

/** The first and last node of a run of siblings. */
export interface Extent {
	readonly first: ESTree.Node;
	readonly last: ESTree.Node;
}

/**
 * The range of an extent, extended up to the comments directly above it (without a blank line in between) and over
 * the comments that start on its last line. Returns null when a comment shares a line with a token on both sides, since
 * it belongs to neither neighbor unambiguously.
 */
export function extentRange(sourceCode: SourceCode, { first, last }: Extent) {
	const start = extentStart(sourceCode, first);
	if (start === null) return null;

	const end = extentEnd(sourceCode, last);
	return end === null ? null : ([start, end] satisfies Range);
}

/** Include comments directly above the first node unless either neighbor could own one. */
export function extentStart(sourceCode: SourceCode, first: ESTree.Node) {
	const previous = sourceCode.getTokenBefore(first);
	let top: ESTree.Node | ESTree.Comment = first;
	const above = sourceCode.getCommentsBefore(first);
	for (let index = above.length - 1; index >= 0; --index) {
		const comment = assertDefined(above[index]);
		if (comment.loc.end.line + 1 < top.loc.start.line) break;
		if (comment.type === 'Shebang' || comment.loc.start.line === previous?.loc.end.line) {
			if (comment.loc.end.line === top.loc.start.line) return null;
			break;
		}
		top = comment;
	}

	const [start] = top.range;
	return start;
}

/** Include trailing comments on the final line unless they also touch the next token. */
function extentEnd(sourceCode: SourceCode, last: ESTree.Node) {
	let bottom: ESTree.Node | ESTree.Comment = last;
	for (const comment of sourceCode.getCommentsAfter(last)) {
		if (comment.loc.start.line !== last.loc.end.line) break;
		bottom = comment;
	}

	const [, end] = bottom.range;
	const next = sourceCode.getTokenAfter(last);
	return bottom === last || next === null || next.loc.start.line > bottom.loc.end.line
		? end
		: null;
}

/**
 * The vertex whose owner contains an identifier, found by binary search on its start. Expects vertices in source order
 * whose owners do not overlap, as the siblings of one scope are, so an identifier that starts in an owner lies within it.
 */
export function enclosingOwner<T extends { readonly owner: ESTree.Node }>(
	vertices: readonly T[],
	{ range: [start] }: ESTree.Node,
) {
	let low = 0;
	let high = vertices.length - 1;
	while (low <= high) {
		const middle = Math.floor((low + high) / 2);
		const vertex = assertDefined(vertices[middle]);
		const [ownerStart, ownerEnd] = vertex.owner.range;
		if (start < ownerStart) high = middle - 1;
		else if (start >= ownerEnd) low = middle + 1;
		else return vertex;
	}
	return null;
}
