/** The only element of a list, or `null` when the list is empty or holds more than one element. */
export function onlyElement<T>(values: readonly T[]) {
	if (values.length !== 1) return null;

	// oxlint-disable-next-line slopstopper/require-array-rest -- The length check proves there is no remainder.
	const [value] = values; // eslint-disable-line slopstopper/require-array-rest
	return value ?? null;
}
