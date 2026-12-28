import type { ESTree } from '@oxlint/plugins';

import { assertDefined } from '#assert.ts';

import type { LocalSubject } from './subjects.ts';

export interface LocalAlias {
	alias: ESTree.TSTypeAliasDeclaration;
	subject: LocalSubject;
}

/** Remove correctly placed aliases from the pending map. */
export function removeCollocatedAliases(aliases: Map<ESTree.Statement, LocalAlias | null>) {
	const scanned = new Set<ESTree.Node>();
	for (const { parent } of aliases.keys()) {
		if (scanned.has(parent)) continue;
		scanned.add(parent);

		let statements: readonly ESTree.Statement[];
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only statement lists can contain adjacent declarations.
		switch (parent.type) {
			case 'Program':
			case 'BlockStatement':
			case 'StaticBlock':
			case 'TSModuleBlock':
				statements = parent.body;
				break;
			case 'SwitchCase':
				statements = parent.consequent;
				break;
			default:
				continue;
		}

		let owner: ESTree.Statement | null = null;
		for (let index = statements.length - 1; index >= 0; --index) {
			const statement = assertDefined(statements[index]);
			const use = aliases.get(statement);
			if (use?.subject.owner === owner) aliases.delete(statement);
			else owner = statement;
		}
	}
}
