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
	/** The object that holds the property. Omit it to restrict the property on every object. */
	readonly object?: string;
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

interface Scope {
	readonly files: string[];
	readonly additions: Restrictions[];
}

/** Collect entries in host order. Resolve inheritance only after all entries have contributed. */
export class RestrictionScopes {
	readonly global = new RestrictionLists();
	readonly #scopes: Scope[] = [];

	append(global: Restrictions | undefined, scoped: ScopedRestrictions[] | undefined) {
		if (typeof global !== 'undefined') this.global.append(global);
		if (typeof scoped === 'undefined') return;
		for (const { files, restrictions } of scoped) {
			const scope = this.#scopes.find(
				({ files: patterns }) =>
					patterns.length === files.length &&
					patterns.every((pattern, index) => pattern === files.at(index)),
			);
			if (typeof scope === 'undefined') {
				this.#scopes.push({ files, additions: [restrictions] });
			} else {
				scope.additions.push(restrictions);
			}
		}
	}

	*overrides() {
		for (const target of this.#scopes) {
			const lists = new RestrictionLists(this.global);
			for (const scope of this.#scopes) {
				if (scope === target) break;
				if (!covers(scope.files, target.files)) continue;
				for (const addition of scope.additions) lists.append(addition);
			}

			for (const addition of target.additions) lists.append(addition);
			yield { files: target.files, lists };
		}
	}
}

const SUFFIX_GLOB_REGEX = /^\*\*\/\*\.[\w.-]+$/u;

/** Only infer containment for identical patterns and literal extension suffixes such as *.ts and *.test.ts. */
function covers(outer: string[], inner: string[]) {
	return inner.every(pattern =>
		outer.some(
			candidate =>
				candidate === pattern ||
				(SUFFIX_GLOB_REGEX.test(candidate) &&
					SUFFIX_GLOB_REGEX.test(pattern) &&
					pattern.endsWith(candidate.slice(4))),
		),
	);
}

/**
 * Restriction lists accumulated across entry points for the list-valued `no-restricted-*` rules, which Oxlint and
 * ESLint replace instead of merge. Each list is stored as the final rule entry with its severity in front, so
 * emitting a rule never copies the list.
 */
export class RestrictionLists {
	readonly #base: RestrictionLists | undefined;
	readonly #imports: ImportOptions = { paths: [], patterns: [] };
	readonly #globals: RestrictionRule<RestrictedGlobal> = ['error'];
	readonly #properties: RestrictionRule<RestrictedProperty> = ['error'];
	readonly #syntax: RestrictionRule<RestrictedSyntax> = ['error'];

	constructor(base?: RestrictionLists) {
		this.#base = base;
	}

	/** Inherit a global list once, on the first scoped contribution to that rule. */
	append(
		{ importPaths, importPatterns, globals, properties, syntax }: Restrictions,
		base = this.#base,
	) {
		if (
			(typeof importPaths !== 'undefined' && importPaths.length > 0) ||
			(typeof importPatterns !== 'undefined' && importPatterns.length > 0)
		) {
			if (
				typeof base !== 'undefined' &&
				this.#imports.paths.length === 0 &&
				this.#imports.patterns.length === 0
			) {
				appendAll(this.#imports.paths, base.#imports.paths);
				appendAll(this.#imports.patterns, base.#imports.patterns);
			}
			if (typeof importPaths !== 'undefined') appendAll(this.#imports.paths, importPaths);
			if (typeof importPatterns !== 'undefined') {
				appendAll(this.#imports.patterns, importPatterns);
			}
		}
		if (typeof globals !== 'undefined' && globals.length > 0) {
			appendScoped(this.#globals, globals, base?.globalsRule());
		}
		if (typeof properties !== 'undefined' && properties.length > 0) {
			appendScoped(this.#properties, properties, base?.propertiesRule());
		}
		if (typeof syntax !== 'undefined' && syntax.length > 0) {
			appendScoped(this.#syntax, syntax, base?.syntaxRule());
		}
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

type RestrictionRule<T> = ['error', ...T[]];

function appendScoped<T>(
	target: RestrictionRule<T>,
	items: readonly T[],
	base: RestrictionRule<T> | null | undefined,
) {
	if (target.length === 1 && base !== null && typeof base !== 'undefined') {
		appendAll(target, base.values().drop(1));
	}
	appendAll(target, items);
}

function appendAll<T>(target: T[], items: Iterable<T>) {
	for (const item of items) target.push(item);
}
