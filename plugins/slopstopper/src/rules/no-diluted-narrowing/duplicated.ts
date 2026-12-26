import { onlyElement } from '#arrays.ts';
import { isWriteTarget, outermostWrapper } from '#ast/members.ts';
import { isWithin, nodesWithin } from '#ast/ranges.ts';

import { conditionKey, conditionsOf } from './conditions.ts';
import { isSamePath } from './paths.ts';
import type { Analysis, Predicate } from './predicates.ts';
import { provenRegions } from './regions.ts';
import type { Trace } from './trace.ts';

/**
 * Another member of the class that repeats every condition of the function and then reads the proven value of `this`. It
 * had to, because the boolean does not narrow the value.
 */
export function duplicateOf(
	{ paths, isCaseComparand, chainKeys }: Analysis,
	{ members, chains }: Trace,
	{ fn, conditions, proofs }: Predicate,
) {
	if (conditions.length < 2) return null;

	const proof = proofs.find(({ path }) => path.root.type === 'ClassBody');
	if (typeof proof === 'undefined') return null;

	const expected = conditions.map(condition => conditionKey(paths, isCaseComparand, condition));
	if (expected.includes(null)) return null;

	const { root, keys } = proof.path;
	const key = onlyElement(keys);
	const reads = key === null ? null : members.get(key);
	if (reads === null || typeof reads === 'undefined') return null;
	for (const chain of nodesWithin(chains, root.range)) {
		if (isWithin(chain.range, fn.range)) continue;

		const holds = chain.operator === '&&';
		let repeated = chainKeys.get(chain);
		if (typeof repeated === 'undefined') {
			const chained = conditionsOf(paths, chain, holds);
			repeated = new Set(
				chained.map(condition => conditionKey(paths, isCaseComparand, condition)),
			);
			chainKeys.set(chain, repeated);
		}
		if (!expected.every(condition => repeated.has(condition))) continue;
		for (const region of provenRegions(paths.bindings, { node: chain, holds })) {
			for (const node of nodesWithin(reads, region)) {
				if (!isSamePath(paths.of(node), proof.path)) continue;
				// Later reads see the new value.
				if (isWriteTarget(outermostWrapper(node))) break;
				return { proof, node: chain };
			}
		}
	}
	return null;
}
