import { expect, test } from 'vitest';

import plugin from './index.ts';

test('every rule declares an empty option schema', () => {
	for (const [name, rule] of Object.entries(plugin.rules)) {
		expect(rule.meta?.schema, name).toEqual([]);
	}
});
