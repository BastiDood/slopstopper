import type {
	Definition,
	DefinitionType,
	Reference,
	ESTree,
	Scope,
	SourceCode,
	Variable,
} from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { unwrap } from '#ast/discriminant.ts';
import { isTypeQueryName, outermostUse } from '#ast/members.ts';

/**
 * Whether an identifier resolves to a local binding with exactly one definition and no write besides its
 * initialization, such as a `const`, or a `let` or parameter that is never reassigned.
 */
export function isUnwritten(sourceCode: SourceCode, identifier: ESTree.IdentifierReference) {
	const variable = resolvedVariable(sourceCode, identifier);
	return variable !== null && isUnwrittenLocal(variable);
}

/** A unique local definition with no writes other than initialization. */
export function isUnwrittenLocal(variable: Variable) {
	return unwrittenDefinition(variable) !== null;
}

export function unwrittenDefinition(variable: Variable) {
	const definition = onlyElement(variable.defs);
	return definition !== null && isLocalBinding(definition.type) && isNeverReassigned(variable)
		? definition
		: null;
}

/** Follows local, non-exported `const` initializers to their sole uses, through TypeScript assertions. */
export function followConstReads(sourceCode: SourceCode, expression: ESTree.Expression) {
	let use: ESTree.Node = expression;
	while (use.parent?.type === 'VariableDeclarator' && use.parent.init === use) {
		const binding = constReads(sourceCode, use.parent);
		if (binding === null || binding.exported) break;

		const read = onlyElement(binding.reads);
		if (read === null || !read.isReadOnly()) break;
		// A self-reference in another branch must not lead back to the same initializer.
		if (read.identifier.range[0] < use.range[1]) break;
		use = outermostUse(read.identifier);
	}
	return use;
}

/** The written type of a named variable or parameter, including rest parameters. */
export function bindingAnnotation({ type, name }: Definition) {
	switch (type) {
		case 'Variable':
		case 'Parameter':
			return identifierAnnotation(name);
		case 'CatchClause':
		case 'ClassName':
		case 'FunctionName':
		case 'ImportBinding':
		case 'ImplicitGlobalVariable':
			return null;
	}
}

/** The written type of an identifier, including an annotation on its rest element. */
export function identifierAnnotation({ typeAnnotation, parent }: ESTree.BindingIdentifier) {
	const own = typeAnnotation ?? null;
	return parent.type === 'RestElement' ? (parent.typeAnnotation ?? own) : own;
}

/** Whether a definition binds a local name. Imports are live bindings that the exporting module can change. */
function isLocalBinding(type: DefinitionType) {
	switch (type) {
		case 'Variable':
		case 'Parameter':
		case 'CatchClause':
		case 'ClassName':
		case 'FunctionName':
			return true;
		case 'ImportBinding':
		case 'ImplicitGlobalVariable':
			return false;
	}
}

/** Whether no reference writes a variable besides its initialization. */
export function isNeverReassigned({ references }: Variable) {
	return references.every(reference => reference.init || !reference.isWrite());
}

/**
 * The only definition of the variable that an identifier resolves to, or `null` when it resolves to none or the
 * variable has no definition or several, as globals and merged declarations do.
 */
export function onlyDefinition(sourceCode: SourceCode, identifier: ESTree.IdentifierReference) {
	const variable = resolvedVariable(sourceCode, identifier);
	return variable === null ? null : onlyElement(variable.defs);
}

/**
 * The variable that an identifier resolves to when a walk over aliases reaches it for the first time, or `null` when it
 * resolves to none or `visited` already holds it. Appends the variable to `visited`, so that a cycle of aliases ends. A
 * walk that must not follow a reassigned alias checks `isNeverReassigned` itself.
 */
export function unvisitedVariable(
	sourceCode: SourceCode,
	visited: Variable[],
	identifier: ESTree.IdentifierReference,
) {
	const variable = resolvedVariable(sourceCode, identifier);
	if (variable === null || visited.includes(variable)) return null;
	visited.push(variable);
	return variable;
}

/** Resolve a single reference without retaining the scope. */
export function resolvedVariable(sourceCode: SourceCode, identifier: ESTree.IdentifierReference) {
	const { references } = sourceCode.getScope(identifier);
	const reference = references.find(candidate => candidate.identifier === identifier);
	return reference?.resolved ?? null;
}

/** Index each scope once when analyzing many references in one file. */
export class BindingIndex {
	readonly sourceCode: SourceCode;
	readonly #scopes = new Map<Scope, Map<Reference['identifier'], Variable>>();

	constructor(sourceCode: SourceCode) {
		this.sourceCode = sourceCode;
	}

	onlyDefinition(identifier: ESTree.IdentifierReference) {
		const variable = this.resolve(identifier);
		return variable === null ? null : onlyElement(variable.defs);
	}

	resolve(identifier: ESTree.IdentifierReference) {
		const scope = this.sourceCode.getScope(identifier);
		let index = this.#scopes.get(scope);
		if (typeof index === 'undefined') {
			index = new Map<Reference['identifier'], Variable>();
			for (const reference of scope.references) {
				if (reference.resolved !== null) {
					index.set(reference.identifier, reference.resolved);
				}
			}
			this.#scopes.set(scope, index);
		}
		return index.get(identifier) ?? null;
	}
}

/**
 * The initializer of a variable that a `const` declarator binds to an identifier, as written, or `null` for any other
 * variable. Only the first such definition counts, so that a declaration that merges with the `const` leaves it intact.
 */
export function firstConstInitializer({ defs }: Variable) {
	for (const definition of defs) {
		const init = constInitializer(definition);
		if (init !== null) return init;
	}
	return null;
}

/** The initializer of a `const` declarator that binds an identifier, as written, or `null` for any other definition. */
export function constInitializer({ node }: Definition) {
	if (node.type !== 'VariableDeclarator' || node.id.type !== 'Identifier') return null;

	const { init, parent } = node;
	return parent.type === 'VariableDeclaration' && parent.kind === 'const' ? init : null;
}

/**
 * The name, variable, and reads in this file of a `const` declarator that binds one identifier, and whether it is
 * exported (see `isExportedVariable`), which lets other modules read it too. Returns `null` when the declarator binds a
 * pattern, belongs to a `let` or `var`, or has neither a local read nor an export.
 */
export function constReads(sourceCode: SourceCode, declarator: ESTree.VariableDeclarator) {
	const { id, parent } = declarator;
	if (
		id.type !== 'Identifier' ||
		parent.type !== 'VariableDeclaration' ||
		parent.kind !== 'const'
	) {
		return null;
	}

	const variable = onlyElement(sourceCode.getDeclaredVariables(declarator));
	if (variable === null) return null;

	const exported = isExportedVariable(variable);
	const reads = exported
		? variable.references.filter(({ init, identifier }) => !init && !isExportName(identifier))
		: readsOf(variable);
	return reads.length === 0 && !exported
		? null
		: { id, declaration: parent, variable, reads, exported };
}

/**
 * Whether a variable is exported: declared by an exported variable declaration, as in `export const x = 1;`, or named
 * by `export { x }` or `export default x`. An exported function or class declaration is not detected.
 */
export function isExportedVariable({ defs, references }: Variable) {
	return (
		defs.some(({ node }) => node.parent?.parent?.type === 'ExportNamedDeclaration') ||
		references.some(({ identifier }) => isExportName(identifier))
	);
}

/** Whether an identifier names a local variable that an `export { x }` or `export default x` exports. */
function isExportName(identifier: ESTree.Node) {
	const wrapper = outermostUse(identifier);
	const { parent } = wrapper;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only export specifiers and default exports export a local name, so `default` covers the rest.
	switch (parent?.type) {
		case 'ExportSpecifier':
			return (
				parent.local === identifier &&
				parent.exportKind !== 'type' &&
				parent.parent.type === 'ExportNamedDeclaration' &&
				parent.parent.exportKind !== 'type'
			);
		case 'ExportDefaultDeclaration':
			return parent.declaration === wrapper;
		default:
			return false;
	}
}

/** The references to a variable other than its initialization, in source order. */
export function readsOf({ references }: Variable) {
	return references.filter(({ init }) => !init);
}

/**
 * Whether code at a node declares or imports a value with the given name, which then shadows a global of that name. A
 * type-only declaration or import names no value, so it shadows nothing.
 */
export function declaresValue(scope: Scope, name: string) {
	return findVariable(scope, name)?.defs.some(isValueDefinition) === true;
}

/** Whether a definition binds a value, unlike an interface, a type alias, a type parameter, or a type-only import. */
function isValueDefinition({ node }: Definition) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only type declarations and imports can be type-only, so `default` covers the rest.
	switch (node.type) {
		case 'TSInterfaceDeclaration':
		case 'TSTypeAliasDeclaration':
		case 'TSTypeParameter':
			return false;
		case 'ImportSpecifier':
			return node.importKind !== 'type' && !isTypeOnlyImport(node.parent);
		case 'ImportDefaultSpecifier':
		case 'ImportNamespaceSpecifier':
			return !isTypeOnlyImport(node.parent);
		default:
			return true;
	}
}

/** Whether a node is an `import type` declaration. */
function isTypeOnlyImport(declaration: ESTree.Node) {
	return declaration.type === 'ImportDeclaration' && declaration.importKind === 'type';
}

/** Whether an expression is the global with the given name, not a local binding that shadows it. */
export function isGlobal(sourceCode: SourceCode, expression: ESTree.Expression, name: string) {
	const node = unwrap(expression);
	return node.type === 'Identifier' && node.name === name && sourceCode.isGlobalReference(node);
}

/** Some Oxlint configurations leave standard constructors unresolved. Exclude every local declaration. */
export function isBuiltinConstructor(
	sourceCode: SourceCode,
	expression: ESTree.Expression,
	name: 'Array' | 'Map' | 'Set' | 'Promise',
) {
	const node = unwrap(expression);
	if (node.type !== 'Identifier' || node.name !== name) return false;

	const variable = findVariable(sourceCode.getScope(node), name);
	return variable === null || (variable.scope.type === 'global' && variable.defs.length === 0);
}

/** Whether a name resolves in the scope chain of a scope, or names a global that code in the scope reads. */
export function isBound(scope: Scope, name: string) {
	return (
		scope.through.some(({ identifier }) => identifier.name === name) ||
		findVariable(scope, name) !== null
	);
}

/** The nearest variable with the given name in a scope or the scopes that enclose it, or `null` when none declares it. */
export function findVariable(scope: Scope, name: string) {
	for (let current: Scope | null = scope; current !== null; current = current.upper) {
		const variable = current.set.get(name);
		if (typeof variable !== 'undefined') return variable;
	}
	return null;
}

/**
 * Whether a reference reads the runtime value rather than naming a type. The TS-ESLint scope manager behind Oxlint
 * exposes an `isValueReference` getter that Oxlint's types omit, and plain `eslint-scope` lacks it entirely, so only an
 * explicit `false` marks a type reference. A `typeof` query, as in `typeof helper` or `typeof helper.length`, still
 * counts as a value reference there, so it is excluded by its position (see `isTypeQueryName`).
 */
export function isValueUse(reference: Reference) {
	return (
		reference.isRead() &&
		(!('isValueReference' in reference) || reference.isValueReference !== false) &&
		!isTypeQueryName(reference.identifier)
	);
}

/** Whether a declaration kind binds a const or let variable. */
export function isConstOrLet(kind: ESTree.VariableDeclaration['kind']) {
	switch (kind) {
		case 'const':
		case 'let':
			return true;
		case 'var':
		case 'using':
		case 'await using':
			return false;
	}
}
