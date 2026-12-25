import { VALIBOT as OXLINT_VALIBOT } from '@bastidood/oxlint-config/valibot';
import type { Linter } from 'eslint';

import type { Entry } from '#compose/index.ts';
import { writeEslintRules } from '#convert/index.ts';

const RULES: Linter.RulesRecord = {};
writeEslintRules(RULES, OXLINT_VALIBOT.config.rules);

/** Valibot schema rules, generated from the Oxlint `valibot` entry point. */
export const VALIBOT: Entry = {
	configs: [{ name: '@bastidood/eslint-config/valibot', rules: RULES }],
	restrictions: OXLINT_VALIBOT.restrictions,
};
