export interface RestrictedImportPath {
	readonly name: string;
	readonly importNames?: string[];
	readonly message: string;
}

export interface RestrictedImportPattern {
	readonly regex: string;
	readonly message: string;
}

export interface RestrictedGlobal {
	readonly name: string;
	readonly message: string;
}

export interface RestrictedProperty {
	readonly object: string;
	readonly property: string;
	readonly message: string;
}

export interface RestrictedSyntax {
	readonly selector: string;
	readonly message: string;
}

export interface Restrictions {
	readonly importPaths?: RestrictedImportPath[];
	readonly importPatterns?: RestrictedImportPattern[];
	readonly globals?: RestrictedGlobal[];
	readonly properties?: RestrictedProperty[];
	readonly syntax?: RestrictedSyntax[];
}

export interface ScopedRestrictions {
	readonly files: string[];
	readonly restrictions: Restrictions;
}

interface ImportOptions {
	readonly paths: RestrictedImportPath[];
	readonly patterns: RestrictedImportPattern[];
}

/**
 * Restriction lists accumulated across entry points for the list-valued `no-restricted-*` rules, which Oxlint and
 * ESLint replace instead of merge. Each list is stored as the final rule entry with its severity in front, so
 * emitting a rule never copies the list.
 */
export class RestrictionLists {
	readonly #imports: ImportOptions = { paths: [], patterns: [] };
	readonly #globals: ['error', ...RestrictedGlobal[]] = ['error'];
	readonly #properties: ['error', ...RestrictedProperty[]] = ['error'];
	readonly #syntax: ['error', ...RestrictedSyntax[]] = ['error'];

	append({ importPaths, importPatterns, globals, properties, syntax }: Restrictions) {
		if (typeof importPaths !== 'undefined') appendAll(this.#imports.paths, importPaths);
		if (typeof importPatterns !== 'undefined') {
			appendAll(this.#imports.patterns, importPatterns);
		}
		if (typeof globals !== 'undefined') appendAll(this.#globals, globals);
		if (typeof properties !== 'undefined') appendAll(this.#properties, properties);
		if (typeof syntax !== 'undefined') appendAll(this.#syntax, syntax);
	}

	/** Copy these lists so that a scoped override can extend them without changing the top-level rules. */
	copy() {
		const copy = new RestrictionLists();
		appendAll(copy.#imports.paths, this.#imports.paths);
		appendAll(copy.#imports.patterns, this.#imports.patterns);
		appendAll(copy.#globals, this.#globals.values().drop(1));
		appendAll(copy.#properties, this.#properties.values().drop(1));
		appendAll(copy.#syntax, this.#syntax.values().drop(1));
		return copy;
	}

	importsRule() {
		const { paths, patterns } = this.#imports;
		return paths.length === 0 && patterns.length === 0
			? null
			: (['error', this.#imports] satisfies ['error', ImportOptions]);
	}

	globalsRule() {
		return this.#globals.length === 1 ? null : this.#globals;
	}

	propertiesRule() {
		return this.#properties.length === 1 ? null : this.#properties;
	}

	syntaxRule() {
		return this.#syntax.length === 1 ? null : this.#syntax;
	}
}

function appendAll<T>(target: T[], items: Iterable<T>) {
	for (const item of items) target.push(item);
}
