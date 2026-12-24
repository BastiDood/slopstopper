import type { CreateRule, Context, Range, SourceCode } from '@oxlint/plugins';

import { assertDefined } from '#assert.ts';
import { type Entry, ParagraphIndex } from '#ast/paragraphs.ts';
import { extentStart } from '#ast/ranges.ts';

const MULTILINE_WHITESPACE_REGEX = /^(?:[\t ]*\r?\n)+[\t ]*$/u;

export const GROUP_RELATED_STATEMENTS = {
	meta: {
		type: 'layout',
		fixable: 'whitespace',
		docs: {
			description: 'Group related declarations, validations, and consumers into Paragraphs.',
		},
		messages: {
			derivation: 'Keep this derivation in the same Paragraph as the declaration it reads.',
			inputs: 'Keep these inputs to the same operation in one Paragraph.',
			validation: 'Keep this condition in the same Paragraph as the value it checks.',
			iteration: 'Keep this loop in the same Paragraph as its setup.',
			construction: 'Keep this statement in the same Paragraph as the value it constructs.',
			result: 'Keep this statement in the same Paragraph as the value it uses.',
			'after-control': 'Start a new Paragraph after the preceding control flow.',
			'independent-control': 'Start a new Paragraph before this independent control flow.',
		},
		schema: [],
	},
	create(context, paragraphs = new ParagraphIndex(context.sourceCode)) {
		return paragraphs.visitor(list => checkSpacing(context, list), 2);
	},
} satisfies CreateRule;

/** Leave same-line code alone and preserve a line terminator even when joining two statements. */
function checkSpacing(context: Context, list: readonly Entry[]) {
	const { sourceCode } = context;
	for (let index = 1; index < list.length; ++index) {
		const { owner: before } = assertDefined(list[index - 1]);
		const current = assertDefined(list[index]);
		const edit = spacingEdit(sourceCode, before, current);
		if (edit === null) continue;
		context.report({
			node: current.owner,
			messageId: current.boundary,
			fix: () => edit,
		});
	}
}

function spacingEdit(
	sourceCode: SourceCode,
	{ loc: before, range: [, start] }: Entry['owner'],
	{ boundary, owner }: Entry,
) {
	const spacing = spacingOf(boundary);
	if (spacing === null) return null;

	const lines = owner.loc.start.line - before.end.line;
	const join = spacing !== 'separate';
	if (lines === 0 || (join && lines === 1)) return null;

	let [end] = owner.range;

	// Larger calculations and leading explanations can mark a separate operation.
	if (
		join &&
		(before.start.line !== before.end.line ||
			(spacing === 'compact' && owner.loc.start.line !== owner.loc.end.line))
	) {
		return null;
	}
	if (sourceCode.text.slice(start, end).includes('/')) {
		if (join) return null;

		// Keep leading comments with the next statement. Any trailing comment leaves a non-whitespace gap.
		const right = extentStart(sourceCode, owner);
		if (right === null) return null;
		end = right;
	}

	const gap = sourceCode.text.slice(start, end);
	if (!MULTILINE_WHITESPACE_REGEX.test(gap)) return null;

	const newline = gap.includes('\r\n') ? '\r\n' : '\n';
	const separator = join ? newline : newline + newline;
	const replacement = separator + gap.slice(gap.lastIndexOf('\n') + 1);
	return replacement === gap ? null : { range: [start, end] satisfies Range, text: replacement };
}

/** A body-only loop input affects declaration placement without forcing a whitespace edit. */
function spacingOf(boundary: Entry['boundary']) {
	switch (boundary) {
		case 'preserve':
		case 'loop-setup':
			return null;
		case 'derivation':
		case 'inputs':
		case 'result':
			return 'compact';
		case 'validation':
		case 'iteration':
		case 'construction':
			return 'join';
		case 'after-control':
		case 'independent-control':
			return 'separate';
	}
}
