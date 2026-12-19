import { RuleTester } from 'oxlint/plugins-dev';

/** Runs rule tests through Oxlint's own linter, parsing every case as TypeScript. */
export const OXLINT_RULE_TESTER = new RuleTester({
	languageOptions: { env: { builtin: true }, parserOptions: { lang: 'ts' } },
});
