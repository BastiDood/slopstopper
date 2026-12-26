import type { CreateRule, ESTree } from '@oxlint/plugins';

import { caseComparandsOf } from '#ast/case-comparand.ts';
import { functionLabel, messageLabel } from '#ast/labels.ts';
import { typeServicesOf } from '#type-services.ts';

import { combinedProof } from './combined.ts';
import type { RuntimeFunction } from './conditions.ts';
import { duplicateOf } from './duplicated.ts';
import { PathIndex } from './paths.ts';
import { type Analysis, type Predicate, predicateOf } from './predicates.ts';
import { recheckOf } from './rechecked.ts';
import { Trace } from './trace.ts';

export const NO_DILUTED_NARROWING = {
	meta: {
		type: 'suggestion',
		docs: {
			description:
				'Disallow functions that narrow a value and then return only a boolean, so that other code must check the value again.',
		},
		messages: {
			repeated:
				'{{function}} checks `{{value}}` but returns only a boolean. Line {{line}} then has to narrow the same value again. Return the narrowed value or a discriminated union instead. Let the caller narrow the result.',
			combined:
				'{{function}} merges the check of `{{value}}` with an unrelated condition into one boolean. A caller cannot narrow the value with it. Return the value when the condition allows it. Let the caller narrow the result.',
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		const paths = new PathIndex(sourceCode);
		const analysis: Analysis = {
			paths,
			isCaseComparand: caseComparandsOf(paths.bindings),
			services: typeServicesOf(sourceCode),
			chainKeys: new Map<ESTree.LogicalExpression, ReadonlySet<string | null>>(),
		};
		const trace = new Trace();
		const predicates: Predicate[] = [];

		return {
			...trace.visitor(),
			'FunctionDeclaration:exit': inspect,
			'FunctionExpression:exit': inspect,
			'ArrowFunctionExpression:exit': inspect,
			'Program:exit'() {
				for (const predicate of predicates) report(predicate);
			},
		};

		function inspect(fn: RuntimeFunction) {
			const predicate = predicateOf(analysis, fn);
			if (predicate !== null) predicates.push(predicate);
		}

		function report(predicate: Predicate) {
			const label = functionLabel(predicate.fn);
			const repeat =
				recheckOf(analysis, trace, predicate) ?? duplicateOf(analysis, trace, predicate);
			if (repeat !== null) {
				const { proof, node } = repeat;
				context.report({
					node: proof.node,
					messageId: 'repeated',
					data: {
						function: label,
						value: messageLabel(sourceCode.getText(proof.subject)),
						line: String(node.loc.start.line),
					},
				});
				return;
			}

			const proof = combinedProof(analysis, predicate);
			if (proof === null) return;
			context.report({
				node: proof.node,
				messageId: 'combined',
				data: { function: label, value: messageLabel(sourceCode.getText(proof.subject)) },
			});
		}
	},
} satisfies CreateRule;
