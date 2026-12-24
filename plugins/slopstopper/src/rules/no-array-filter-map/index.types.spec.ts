import { eslintRule, TYPED_RULE_TESTER } from '#testing/eslint-rule-tester.ts';

import { NO_ARRAY_FILTER_MAP } from './index.ts';

TYPED_RULE_TESTER.run('no-array-filter-map', eslintRule(NO_ARRAY_FILTER_MAP), {
	valid: [
		// `filter` resolves to the iterator helper of `IteratorObject`, which is lazy.
		'declare function load(): IteratorObject<number>; load().filter(x => x > 0).map(x => x * 2).toArray();',
		'declare function load(): IteratorObject<number>; const positives = load().filter(x => x > 0); positives.filter(x => x < 5).toArray();',
		'type Array<T> = { map(fn: (item: T) => T): Array<T> }; function refine(xs: Array<number>) { return xs.map(x => x + 1).map(x => x * 2); }',
	],
	invalid: [
		// Only the type checker proves that the result of `load()` is an array.
		{
			code: 'declare function load(): number[]; load().filter(x => x > 0).map(x => x * 2);',
			errors: [
				{
					messageId: 'arrayFilterMap',
					data: { receiver: 'load()', first: 'filter', second: 'map' },
				},
			],
		},
		{
			code: 'declare function load(): readonly number[]; const elements = load().filter(x => x > 0); elements.filter(x => x < 5);',
			errors: [
				{
					messageId: 'arrayFilterMap',
					data: { receiver: 'load()', first: 'filter', second: 'filter' },
				},
			],
		},
	],
});
