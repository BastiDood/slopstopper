import type { ESTree } from '@oxlint/plugins';

/**
 * The name of a public property that a key spells out statically: an identifier that is not computed, or a string or
 * number literal, computed or not. Returns `null` for a private name and for any other computed key.
 */
export function propertyName(key: ESTree.PropertyKey, computed: boolean) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only identifiers and literals spell out a public name, so `default` covers the rest.
	switch (key.type) {
		case 'Identifier':
			return computed ? null : key.name;
		case 'Literal':
			return literalKey(key.value);
		default:
			return null;
	}
}

/**
 * The name of an identifier or private name key that is not computed, without the `#` of a private name. Returns `null`
 * for literals and computed keys.
 */
export function identifierName(key: ESTree.PropertyKey, computed: boolean) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only the two identifier kinds have a name, so `default` covers the rest.
	switch (key.type) {
		case 'Identifier':
		case 'PrivateIdentifier':
			return computed ? null : key.name;
		default:
			return null;
	}
}

/** The string name a literal value gives a public property. */
export function literalKey(value: unknown) {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only strings and numbers spell public keys.
	switch (typeof value) {
		case 'string':
		case 'number':
			return String(value);
		default:
			return null;
	}
}
