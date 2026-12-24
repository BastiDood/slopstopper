import type { ESTree } from '@oxlint/plugins';

import { assertDefined } from '#assert.ts';

import type { LocalSubject } from './subjects.ts';

export interface LocalAlias {
	alias: ESTree.TSTypeAliasDeclaration;
	subject: LocalSubject;
}

/** Remove correctly placed aliases from the pending map, then yield the remaining diagnostics. */
export function* findMisplacedAliases(
	lists: readonly (readonly ESTree.Node[])[],
	aliases: Map<ESTree.Node, LocalAlias>,
) {
	if (aliases.size === 0) return;

	for (const statements of lists) {
		let owner: ESTree.Node | null = null;
		for (let index = statements.length - 1; index >= 0; --index) {
			const statement = assertDefined(statements[index]);
			const use = aliases.get(statement);
			if (use?.subject.owner === owner) aliases.delete(statement);
			else owner = statement;
		}
	}

	yield* aliases;
}
