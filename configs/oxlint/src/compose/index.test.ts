import { describe, expect, test } from 'vitest';

import { compose } from './index.ts';

const PARENT_IMPORTS = {
	config: { plugins: ['typescript' as const], rules: { eqeqeq: 'error' as const } },
	restrictions: {
		importPatterns: [{ regex: String.raw`^\.\./`, message: 'no parent imports' }],
		globals: [{ name: 'undefined', message: 'no undefined' }],
		properties: [{ object: 'process', property: 'env', message: 'no env' }],
		syntax: [{ selector: '[accessibility="private"]', message: 'no private' }],
	},
};

const REACT = {
	config: {
		plugins: ['typescript' as const, 'react' as const],
		jsPlugins: [{ name: 'eslint-js', specifier: 'oxlint-plugin-eslint' }],
		rules: { eqeqeq: 'off' as const, 'react/jsx-key': 'error' as const },
	},
	restrictions: {
		importPaths: [{ name: 'react', importNames: ['useEffect'], message: 'no useEffect' }],
		globals: [{ name: 'event', message: 'no event' }],
		properties: [{ object: 'Math', property: 'random', message: 'no random' }],
		syntax: [{ selector: 'DebuggerStatement', message: 'no debugger' }],
	},
	scopedRestrictions: [
		{
			files: ['**/*.tsx'],
			restrictions: { importPaths: [{ name: 'react-dom', message: 'no react-dom' }] },
		},
	],
};

describe('compose', () => {
	const config = compose(PARENT_IMPORTS, REACT);

	test('inherits each global restriction once across repeated scoped contributions', () => {
		const files = ['**/*.ts'];
		const { overrides } = compose(PARENT_IMPORTS, {
			config: {},
			scopedRestrictions: [
				{ files, restrictions: REACT.restrictions },
				{ files, restrictions: REACT.restrictions },
			],
		});
		const [scope] = overrides;
		const { importPatterns, globals, properties, syntax } = PARENT_IMPORTS.restrictions;
		const {
			importPaths,
			globals: moreGlobals,
			properties: moreProperties,
			syntax: moreSyntax,
		} = REACT.restrictions;
		expect(scope?.rules).toEqual({
			'no-restricted-imports': [
				'error',
				{
					patterns: importPatterns,
					paths: [...importPaths, ...importPaths],
				},
			],
			'no-restricted-globals': ['error', ...globals, ...moreGlobals, ...moreGlobals],
			'no-restricted-properties': [
				'error',
				...properties,
				...moreProperties,
				...moreProperties,
			],
			'eslint-js/no-restricted-syntax': ['error', ...syntax, ...moreSyntax, ...moreSyntax],
		});
	});

	test('combines equal scopes and inherits broader suffixes without leaking into other files', () => {
		const broad = { selector: 'WithStatement', message: 'broad' };
		const first = { selector: 'DebuggerStatement', message: 'first' };
		const second = { selector: 'ForInStatement', message: 'second' };
		const { overrides } = compose(
			PARENT_IMPORTS,
			{
				config: {},
				scopedRestrictions: [
					{ files: ['**/*.ts'], restrictions: { syntax: [broad] } },
					{ files: ['**/*.test.ts'], restrictions: { syntax: [first] } },
					{ files: ['**/*.mts'], restrictions: { syntax: [second] } },
				],
			},
			{
				config: {},
				scopedRestrictions: [
					{ files: ['**/*.test.ts'], restrictions: { syntax: [second] } },
				],
			},
		);
		const global = { selector: '[accessibility="private"]', message: 'no private' };
		expect(overrides.map(({ rules }) => rules?.['eslint-js/no-restricted-syntax'])).toEqual([
			['error', global, broad],
			['error', global, broad, first, second],
			['error', global, second],
		]);
	});

	test('keeps distinct file lists separate and registers scoped syntax without global syntax', () => {
		const syntax = [{ selector: 'DebuggerStatement', message: 'debugger' }];
		const { jsPlugins, overrides } = compose({
			config: {},
			scopedRestrictions: [
				{ files: ['a,b', 'c'], restrictions: { syntax } },
				{
					files: ['a', 'b,c'],
					restrictions: { globals: [{ name: 'window', message: 'browser' }], syntax: [] },
				},
				{
					files: ['a,b', 'c'],
					restrictions: {
						properties: [{ object: 'Math', property: 'random', message: 'random' }],
					},
				},
			],
		});
		expect(jsPlugins).toEqual([{ name: 'eslint-js', specifier: 'oxlint-plugin-eslint' }]);
		expect(overrides.map(({ rules }) => Object.keys(rules ?? {}))).toEqual([
			['no-restricted-properties', 'eslint-js/no-restricted-syntax'],
			['no-restricted-globals'],
		]);
	});

	test('concatenates every restriction list across entries', () => {
		expect(config.rules['no-restricted-imports']).toEqual([
			'error',
			{
				paths: [{ name: 'react', importNames: ['useEffect'], message: 'no useEffect' }],
				patterns: [{ regex: String.raw`^\.\./`, message: 'no parent imports' }],
			},
		]);
		expect(config.rules['no-restricted-globals']).toEqual([
			'error',
			{ name: 'undefined', message: 'no undefined' },
			{ name: 'event', message: 'no event' },
		]);
		expect(config.rules['no-restricted-properties']).toEqual([
			'error',
			{ object: 'process', property: 'env', message: 'no env' },
			{ object: 'Math', property: 'random', message: 'no random' },
		]);
		expect(config.rules['eslint-js/no-restricted-syntax']).toEqual([
			'error',
			{ selector: '[accessibility="private"]', message: 'no private' },
			{ selector: 'DebuggerStatement', message: 'no debugger' },
		]);
	});

	test('inherits the global list for the scoped rule without resetting unrelated rules', () => {
		expect(config.overrides).toEqual([
			{
				files: ['**/*.tsx'],
				rules: {
					'no-restricted-imports': [
						'error',
						{
							paths: [
								{
									name: 'react',
									importNames: ['useEffect'],
									message: 'no useEffect',
								},
								{ name: 'react-dom', message: 'no react-dom' },
							],
							patterns: [{ regex: String.raw`^\.\./`, message: 'no parent imports' }],
						},
					],
				},
			},
		]);
	});

	test('merges options, letting later entries win', () => {
		const { options } = compose(
			{ config: { options: { typeAware: true, denyWarnings: true } } },
			{ config: { options: { denyWarnings: false } } },
		);
		expect(options).toEqual({ typeAware: true, denyWarnings: false });
	});

	test('merges plugins and JS plugins by name', () => {
		expect(config.plugins).toEqual(['typescript', 'react']);
		expect(config.jsPlugins).toEqual([
			{ name: 'eslint-js', specifier: 'oxlint-plugin-eslint' },
		]);
	});

	test('registers the eslint-js plugin only when a syntax restriction exists', () => {
		const { jsPlugins: pluginsWithoutSyntax, rules } = compose({
			config: { rules: { eqeqeq: 'error' } },
		});
		expect(pluginsWithoutSyntax).toEqual([]);
		expect(rules).toEqual({ eqeqeq: 'error' });

		const { jsPlugins: pluginsWithSyntax } = compose({
			config: {},
			restrictions: PARENT_IMPORTS.restrictions,
		});
		expect(pluginsWithSyntax).toEqual([
			{ name: 'eslint-js', specifier: 'oxlint-plugin-eslint' },
		]);
	});
});
