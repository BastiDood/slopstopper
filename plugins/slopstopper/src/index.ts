import {
	type Context,
	type CreateRule,
	definePlugin,
	type ESTree,
	type SourceCode,
	type Visitor,
} from '@oxlint/plugins';

import { DecisionIndex } from '#ast/decisions.ts';
import { IntersectionIndex } from '#ast/extendable.ts';
import { ParagraphIndex } from '#ast/paragraphs.ts';
import { ReturnContracts } from '#ast/return-types.ts';

import { CONSISTENT_RE_EXPORTS } from './rules/consistent-re-exports/index.ts';
import { DESTRUCTURE_ON_SIGHT } from './rules/destructure-on-sight/index.ts';
import { GROUP_RELATED_STATEMENTS } from './rules/group-related-statements/index.ts';
import { HANDLE_OR_RETHROW } from './rules/handle-or-rethrow/index.ts';
import { MERGE_EXCLUSIVE_BRANCHES } from './rules/merge-exclusive-branches/index.ts';
import { NEEDLESS_TYPE_INTERSECTION } from './rules/needless-type-intersection/index.ts';
import { NO_AD_HOC_DERIVED_TYPES } from './rules/no-ad-hoc-derived-types/index.ts';
import { NO_ALIAS_OBJECT_TYPE } from './rules/no-alias-object-type/index.ts';
import { NO_ARRAY_FILTER_MAP } from './rules/no-array-filter-map/index.ts';
import { NO_ARRAY_INDEXING } from './rules/no-array-indexing/index.ts';
import { NO_ASSEMBLED_CLASS_NAMES } from './rules/no-assembled-class-names/index.ts';
import { NO_CONDITIONAL_SPREAD } from './rules/no-conditional-spread/index.ts';
import { NO_DEFAULTED_QUERY_KEY } from './rules/no-defaulted-query-key/index.ts';
import { NO_DILUTED_NARROWING } from './rules/no-diluted-narrowing/index.ts';
import { NO_EMPTY_ITERATION_FALLBACK } from './rules/no-empty-iteration-fallback/index.ts';
import { NO_OPTIONAL_TEMPLATE_ITERATION } from './rules/no-empty-iteration-fallback/templates.ts';
import { NO_GROUPED_OPERANDS } from './rules/no-grouped-operands/index.ts';
import { NO_INFERRABLE_RETURN_TYPE } from './rules/no-inferrable-return-type/index.ts';
import { NO_KNOWN_VALUE_WIDENING } from './rules/no-known-value-widening/index.ts';
import { NO_MULTIPLE_OPTIONAL_PARAMETERS } from './rules/no-multiple-optional-parameters/index.ts';
import { NO_MUTATE_CALLBACK_CACHE_UPDATE } from './rules/no-mutate-callback-cache-update/index.ts';
import { NO_NEGATED_GROUP } from './rules/no-negated-group/index.ts';
import { NO_NEGATED_QUANTIFIER_CALLBACK } from './rules/no-negated-quantifier-callback/index.ts';
import { NO_NON_BOOLEAN_LOGICAL } from './rules/no-non-boolean-logical/index.ts';
import { NO_PLAIN_TEMPLATE_LITERAL } from './rules/no-plain-template-literal/index.ts';
import { NO_POSITIONAL_SCALARS } from './rules/no-positional-scalars/index.ts';
import { NO_PREMATURE_DECLARATION } from './rules/no-premature-declaration/index.ts';
import { NO_PRIVATE_MODIFIER } from './rules/no-private-modifier/index.ts';
import { NO_REDUCE_ACCUMULATOR_COPY } from './rules/no-reduce-accumulator-copy/index.ts';
import { NO_RENDER_SCOPED_TABLE_SCHEMA } from './rules/no-render-scoped-table-schema/index.ts';
import { NO_REPEATED_CALLS } from './rules/no-repeated-calls/index.ts';
import { NO_REPEATED_CHECKS } from './rules/no-repeated-checks/index.ts';
import { NO_REPEATED_TYPE_EXPRESSIONS } from './rules/no-repeated-type-expressions/index.ts';
import { NO_STANDALONE_MUTATE_ASYNC } from './rules/no-standalone-mutate-async/index.ts';
import { NO_TEMPORARY_ACCESS } from './rules/no-temporary-access/index.ts';
import { NO_TYPE_PREDICATES } from './rules/no-type-predicates/index.ts';
import { NO_UNKNOWN_RETURNS } from './rules/no-unknown-returns/index.ts';
import { NO_UNKNOWN_TYPE_ALIASES } from './rules/no-unknown-type-aliases/index.ts';
import { NO_UNSAFE_DICTIONARY_TYPE } from './rules/no-unsafe-dictionary-type/index.ts';
import { NO_UNTYPED_EMPTY_INITIALIZER } from './rules/no-untyped-empty-initializer/index.ts';
import { NO_USELESS_ALIAS } from './rules/no-useless-alias/index.ts';
import { PREFER_CALLER_GUARD } from './rules/prefer-caller-guard/index.ts';
import { PREFER_CLASS_CONDITIONS } from './rules/prefer-class-conditions/index.ts';
import { PREFER_CLASS_OVER_FACTORY } from './rules/prefer-class-over-factory/index.ts';
import { PREFER_DE_MORGAN } from './rules/prefer-de-morgan/index.ts';
import { PREFER_DISCRIMINATED_UNION } from './rules/prefer-discriminated-union/index.ts';
import { PREFER_EARLY_RETURN } from './rules/prefer-early-return/index.ts';
import { PREFER_FLAT_PROMISE_ALL } from './rules/prefer-flat-promise-all/index.ts';
import { PREFER_HOISTED_REGEX } from './rules/prefer-hoisted-regex/index.ts';
import { PREFER_ITERATOR_COLLECTION } from './rules/prefer-iterator-collection/index.ts';
import { PREFER_PREFIX_INCREMENT } from './rules/prefer-prefix-increment/index.ts';
import { PREFER_QUERY_KEY_CONTEXT } from './rules/prefer-query-key-context/index.ts';
import { PREFER_SCALAR_CONSTANTS } from './rules/prefer-scalar-constants/index.ts';
import { PREFER_SHADOWING } from './rules/prefer-shadowing/index.ts';
import { PREFER_SWITCH_LOOKUP } from './rules/prefer-switch-lookup/index.ts';
import { PREFER_SWITCH } from './rules/prefer-switch/index.ts';
import { PREFER_TABLE_ATOMS } from './rules/prefer-table-atoms/index.ts';
import { PREFER_TYPEOF_UNDEFINED } from './rules/prefer-typeof-undefined/index.ts';
import { PREFER_WHILE_TRUE } from './rules/prefer-while-true/index.ts';
import { REQUIRE_ARRAY_REST } from './rules/require-array-rest/index.ts';
import { REQUIRE_CONSTANT_CASE } from './rules/require-constant-case/index.ts';
import { REQUIRE_EXCLUSIVE_INDETERMINATE } from './rules/require-exclusive-indeterminate/index.ts';
import { REQUIRE_TABLE_STATE_PAIRS } from './rules/require-table-state-pairs/index.ts';
import { STEPDOWN_ORDER } from './rules/stepdown-order/index.ts';

/** The slopstopper rules, loadable as an Oxlint JS plugin and as an ESLint plugin. */
export default createPlugin();

function createPlugin() {
	const decisions = shareAnalysis(sourceCode => new DecisionIndex(sourceCode));
	const intersections = shareAnalysis(sourceCode => new IntersectionIndex(sourceCode));
	const paragraphs = shareAnalysis(sourceCode => new ParagraphIndex(sourceCode));
	const contracts = shareAnalysis(sourceCode => new ReturnContracts(sourceCode));
	const operands = shareAnalysis(() => ({
		iteration: new WeakSet<ESTree.Node>(),
		logical: new WeakSet<ESTree.Node>(),
	}));

	return definePlugin({
		meta: { name: 'slopstopper' },
		rules: {
			'consistent-re-exports': CONSISTENT_RE_EXPORTS,
			'destructure-on-sight': DESTRUCTURE_ON_SIGHT,
			'group-related-statements': paragraphs(GROUP_RELATED_STATEMENTS),
			'handle-or-rethrow': HANDLE_OR_RETHROW,
			'merge-exclusive-branches': decisions(MERGE_EXCLUSIVE_BRANCHES),
			'needless-type-intersection': intersections(NEEDLESS_TYPE_INTERSECTION),
			'no-ad-hoc-derived-types': NO_AD_HOC_DERIVED_TYPES,
			'no-alias-object-type': intersections(NO_ALIAS_OBJECT_TYPE),
			'no-array-filter-map': NO_ARRAY_FILTER_MAP,
			'no-array-indexing': NO_ARRAY_INDEXING,
			'no-assembled-class-names': NO_ASSEMBLED_CLASS_NAMES,
			'no-conditional-spread': NO_CONDITIONAL_SPREAD,
			'no-defaulted-query-key': NO_DEFAULTED_QUERY_KEY,
			'no-diluted-narrowing': NO_DILUTED_NARROWING,
			'no-empty-iteration-fallback': operands(NO_EMPTY_ITERATION_FALLBACK),
			'no-grouped-operands': operands(NO_GROUPED_OPERANDS),
			'no-inferrable-return-type': contracts(NO_INFERRABLE_RETURN_TYPE),
			'no-known-value-widening': contracts(NO_KNOWN_VALUE_WIDENING),
			'no-multiple-optional-parameters': NO_MULTIPLE_OPTIONAL_PARAMETERS,
			'no-mutate-callback-cache-update': NO_MUTATE_CALLBACK_CACHE_UPDATE,
			'no-negated-group': NO_NEGATED_GROUP,
			'no-negated-quantifier-callback': NO_NEGATED_QUANTIFIER_CALLBACK,
			'no-non-boolean-logical': operands(NO_NON_BOOLEAN_LOGICAL),
			'no-optional-template-iteration': operands(NO_OPTIONAL_TEMPLATE_ITERATION),
			'no-plain-template-literal': NO_PLAIN_TEMPLATE_LITERAL,
			'no-positional-scalars': NO_POSITIONAL_SCALARS,
			'no-premature-declaration': paragraphs(NO_PREMATURE_DECLARATION),
			'no-private-modifier': NO_PRIVATE_MODIFIER,
			'no-reduce-accumulator-copy': NO_REDUCE_ACCUMULATOR_COPY,
			'no-repeated-calls': NO_REPEATED_CALLS,
			'no-repeated-checks': decisions(NO_REPEATED_CHECKS),
			'no-repeated-type-expressions': NO_REPEATED_TYPE_EXPRESSIONS,
			'no-render-scoped-table-schema': NO_RENDER_SCOPED_TABLE_SCHEMA,
			'no-standalone-mutate-async': NO_STANDALONE_MUTATE_ASYNC,
			'no-temporary-access': NO_TEMPORARY_ACCESS,
			'no-type-predicates': NO_TYPE_PREDICATES,
			'no-unknown-returns': contracts(NO_UNKNOWN_RETURNS),
			'no-unknown-type-aliases': NO_UNKNOWN_TYPE_ALIASES,
			'no-unsafe-dictionary-type': NO_UNSAFE_DICTIONARY_TYPE,
			'no-untyped-empty-initializer': NO_UNTYPED_EMPTY_INITIALIZER,
			'no-useless-alias': NO_USELESS_ALIAS,
			'prefer-caller-guard': PREFER_CALLER_GUARD,
			'prefer-class-conditions': PREFER_CLASS_CONDITIONS,
			'prefer-class-over-factory': PREFER_CLASS_OVER_FACTORY,
			'prefer-de-morgan': PREFER_DE_MORGAN,
			'prefer-discriminated-union': PREFER_DISCRIMINATED_UNION,
			'prefer-early-return': decisions(PREFER_EARLY_RETURN),
			'prefer-flat-promise-all': PREFER_FLAT_PROMISE_ALL,
			'prefer-hoisted-regex': PREFER_HOISTED_REGEX,
			'prefer-iterator-collection': PREFER_ITERATOR_COLLECTION,
			'prefer-prefix-increment': PREFER_PREFIX_INCREMENT,
			'prefer-scalar-constants': PREFER_SCALAR_CONSTANTS,
			'prefer-shadowing': PREFER_SHADOWING,
			'prefer-query-key-context': PREFER_QUERY_KEY_CONTEXT,
			'prefer-switch': decisions(PREFER_SWITCH),
			'prefer-switch-lookup': decisions(PREFER_SWITCH_LOOKUP),
			'prefer-table-atoms': PREFER_TABLE_ATOMS,
			'prefer-typeof-undefined': PREFER_TYPEOF_UNDEFINED,
			'prefer-while-true': PREFER_WHILE_TRUE,
			'require-constant-case': REQUIRE_CONSTANT_CASE,
			'require-exclusive-indeterminate': REQUIRE_EXCLUSIVE_INDETERMINATE,
			'require-table-state-pairs': REQUIRE_TABLE_STATE_PAIRS,
			'require-array-rest': REQUIRE_ARRAY_REST,
			'stepdown-order': STEPDOWN_ORDER,
		},
	});
}

/** Rules are created before traversal. Share analysis only during setup, even when a host reuses a SourceCode or AST. */
function shareAnalysis<T>(createAnalysis: (sourceCode: SourceCode) => T) {
	const pending = new WeakMap<ESTree.Program, T>();
	return (rule: {
		meta: NonNullable<CreateRule['meta']>;
		create: (context: Context, analysis: T) => Visitor;
	}) =>
		({
			meta: rule.meta,
			create(context) {
				const { sourceCode } = context;
				const { ast } = sourceCode;
				let analysis = pending.get(ast);
				if (typeof analysis === 'undefined') {
					analysis = createAnalysis(sourceCode);
					pending.set(ast, analysis);
				}

				// A previous setup may have stopped before Program. Every visitor can release the entry.
				const visitor = rule.create(context, analysis);
				return {
					...visitor,
					Program(node) {
						pending.delete(node);
						const { Program: onProgram } = visitor;
						onProgram?.(node);
					},
				};
			},
		}) satisfies CreateRule;
}
