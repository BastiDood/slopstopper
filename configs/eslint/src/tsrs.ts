import type { Entry } from './compose/index.ts';

/** Select the experimental tsrs project service after CORE for standard JavaScript and TypeScript files. */
export const TSRS: Entry = tsrsEntry('@bastidood/eslint-config/tsrs', false);

/** Allow tsrs to execute external code such as content mappers from a trusted tsconfig.json. */
export const TSRS_WITH_EXTERNAL_CODE: Entry = tsrsEntry(
	'@bastidood/eslint-config/tsrs-with-external-code',
	true,
);

function tsrsEntry(name: string, runExternalCode: boolean) {
	return {
		configs: [
			{
				name,
				languageOptions: {
					parserOptions: {
						projectService: { EXPERIMENTAL_backend: { type: 'tsrs', runExternalCode } },
					},
				},
			},
		],
	};
}
