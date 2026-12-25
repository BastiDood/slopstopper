import type { ESTree } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import type { BindingIndex } from '#ast/bindings.ts';
import { unwrap } from '#ast/discriminant.ts';

const ZOD_PACKAGE_REGEX = /^zod(?:\/|$)/u;

/** A function of a schema library that a callee names, or `null` when the callee names anything else. */
export function schemaFunction(bindings: BindingIndex, callee: ESTree.Expression) {
	const node = unwrap(callee);
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only names and members name an import, so `default` covers the rest.
	switch (node.type) {
		case 'Identifier':
			return namedFunction(bindings, node);
		case 'MemberExpression':
			return memberFunction(bindings, node);
		default:
			return null;
	}
}

/** The function that a named import binds, such as `union` in `import { union } from 'valibot'`. */
function namedFunction(bindings: BindingIndex, identifier: ESTree.IdentifierReference) {
	const specifier = importSpecifier(bindings, identifier);
	if (specifier?.type !== 'ImportSpecifier') return null;

	const library = libraryOf(specifier);
	return library === null ? null : { library, name: importedName(specifier), member: null };
}

/** The function that a member of an imported namespace names, such as `v.union` or `z.union`. */
function memberFunction(
	bindings: BindingIndex,
	{ object, property, computed }: ESTree.MemberExpression,
) {
	if (object.type !== 'Identifier' || property.type !== 'Identifier' || computed) return null;

	const specifier = importSpecifier(bindings, object);
	if (specifier === null) return null;
	// `z` is the only named import that holds the functions of its library.
	if (specifier.type === 'ImportSpecifier' && importedName(specifier) !== 'z') return null;

	const library = libraryOf(specifier);
	return library === null ? null : { library, name: property.name, member: property };
}

/** The import specifier that binds an identifier, or `null` when the identifier is no import. */
function importSpecifier(bindings: BindingIndex, identifier: ESTree.IdentifierReference) {
	const variable = bindings.resolve(identifier);
	if (variable === null) return null;

	const definition = onlyElement(variable.defs);
	if (definition === null) return null;

	const { node } = definition;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only imports bind a library, so `default` covers the rest.
	switch (node.type) {
		case 'ImportSpecifier':
		case 'ImportDefaultSpecifier':
		case 'ImportNamespaceSpecifier':
			return node;
		default:
			return null;
	}
}

function importedName({ imported }: ESTree.ImportSpecifier) {
	return imported.type === 'Literal' ? imported.value : imported.name;
}

function libraryOf({ parent }: ESTree.Node) {
	return parent?.type === 'ImportDeclaration' ? schemaLibrary(parent) : null;
}

/** The schema library that a declaration imports, or `null` for any other module. */
export function schemaLibrary({ source: { value } }: ESTree.ImportDeclaration) {
	if (value === 'valibot') return 'valibot' as const;
	return ZOD_PACKAGE_REGEX.test(value) ? ('zod' as const) : null;
}
