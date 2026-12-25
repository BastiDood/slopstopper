import { ZOD as OXLINT_ZOD } from '@bastidood/oxlint-config/zod';
import type { Linter } from 'eslint';

import type { Entry } from '#compose/index.ts';
import { writeEslintRules } from '#convert/index.ts';

const RULES: Linter.RulesRecord = {};
writeEslintRules(RULES, OXLINT_ZOD.config.rules);

/** Zod schema rules, generated from the Oxlint `zod` entry point. */
export const ZOD: Entry = {
	configs: [{ name: '@bastidood/eslint-config/zod', rules: RULES }],
	restrictions: OXLINT_ZOD.restrictions,
};
