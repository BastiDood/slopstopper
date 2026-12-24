import type { ExternalPluginEntry, OxlintConfig, OxlintOverride } from 'oxlint';

import {
	type RestrictionLists,
	RestrictionScopes,
	type Restrictions,
	type ScopedRestrictions,
} from '#restrictions/index.ts';

/** An entry point: an Oxlint configuration plus the restriction lists that `compose` concatenates. */
export interface Entry {
	readonly config: OxlintConfig;
	readonly restrictions?: Restrictions;
	readonly scopedRestrictions?: ScopedRestrictions[];
}

type Rules = NonNullable<OxlintConfig['rules']>;
type Plugin = NonNullable<OxlintConfig['plugins']>[number];

/**
 * The composed configuration. Its fields are spelled out because the declaration emit cannot name some of Oxlint's
 * option types otherwise.
 */
export interface ComposedConfig extends OxlintConfig {
	plugins: Plugin[];
	jsPlugins: ExternalPluginEntry[];
	categories: NonNullable<OxlintConfig['categories']>;
	env: NonNullable<OxlintConfig['env']>;
	globals: NonNullable<OxlintConfig['globals']>;
	ignorePatterns: string[];
	options: NonNullable<OxlintConfig['options']>;
	overrides: OxlintOverride[];
	rules: Rules;
}

const ESLINT_JS_PLUGIN = { name: 'eslint-js', specifier: 'oxlint-plugin-eslint' };

/**
 * Compose entry points into one Oxlint configuration for `extends`. Each scoped override inherits
 * the global lists it extends and leaves unrelated rules untouched.
 */
// oxlint-disable-next-line slopstopper/no-inferrable-return-type -- `tsdown` cannot emit the inferred type, which references Oxlint's unexported `OxlintOptions` (TS4058).
export function compose(...entries: Entry[]): ComposedConfig {
	const plugins = new Set<Plugin>();
	const jsPlugins = new Map<string, ExternalPluginEntry>();
	const categories: NonNullable<OxlintConfig['categories']> = {};
	const env: NonNullable<OxlintConfig['env']> = {};
	const globals: NonNullable<OxlintConfig['globals']> = {};
	const options: NonNullable<OxlintConfig['options']> = {};
	const ignorePatterns: string[] = [];
	const overrides: OxlintOverride[] = [];
	const rules: Rules = {};
	const restrictions = new RestrictionScopes();
	for (const {
		config: {
			plugins: entryPlugins,
			jsPlugins: entryJsPlugins,
			categories: entryCategories,
			env: entryEnv,
			globals: entryGlobals,
			ignorePatterns: entryIgnorePatterns,
			options: entryOptions,
			overrides: entryOverrides,
			rules: entryRules,
		},
		restrictions: entryRestrictions,
		scopedRestrictions,
	} of entries) {
		if (typeof entryPlugins !== 'undefined') {
			for (const plugin of entryPlugins) plugins.add(plugin);
		}
		if (typeof entryJsPlugins !== 'undefined' && entryJsPlugins !== null) {
			for (const plugin of entryJsPlugins) jsPlugins.set(pluginName(plugin), plugin);
		}
		Object.assign(categories, entryCategories);
		Object.assign(env, entryEnv);
		Object.assign(globals, entryGlobals);
		Object.assign(options, entryOptions);
		Object.assign(rules, entryRules);
		if (typeof entryIgnorePatterns !== 'undefined') {
			for (const pattern of entryIgnorePatterns) ignorePatterns.push(pattern);
		}
		if (typeof entryOverrides !== 'undefined') {
			for (const override of entryOverrides) overrides.push(override);
		}
		restrictions.append(entryRestrictions, scopedRestrictions);
	}

	writeRestrictionRules(rules, restrictions.global, jsPlugins);
	for (const { files, lists } of restrictions.overrides()) {
		const scopedRules: Rules = {};
		writeRestrictionRules(scopedRules, lists, jsPlugins);
		overrides.push({ files, rules: scopedRules });
	}

	return {
		plugins: [...plugins],
		jsPlugins: jsPlugins.values().toArray(),
		categories,
		env,
		globals,
		ignorePatterns,
		options,
		overrides,
		rules,
	};
}

function writeRestrictionRules(
	rules: Rules,
	lists: RestrictionLists,
	jsPlugins: Map<string, ExternalPluginEntry>,
) {
	const imports = lists.importsRule();
	if (imports !== null) rules['no-restricted-imports'] = imports;

	const globals = lists.globalsRule();
	if (globals !== null) rules['no-restricted-globals'] = globals;

	const properties = lists.propertiesRule();
	if (properties !== null) rules['no-restricted-properties'] = properties;

	const syntax = lists.syntaxRule();
	if (syntax === null) return;
	rules['eslint-js/no-restricted-syntax'] = syntax;
	jsPlugins.set(ESLINT_JS_PLUGIN.name, ESLINT_JS_PLUGIN);
}

function pluginName(plugin: ExternalPluginEntry) {
	return typeof plugin === 'string' ? plugin : plugin.name;
}
