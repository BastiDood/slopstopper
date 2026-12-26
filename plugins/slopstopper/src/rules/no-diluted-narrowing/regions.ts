import type { ESTree, Range, Variable } from '@oxlint/plugins';

import { type BindingIndex, readsOf } from '#ast/bindings.ts';
import { alwaysExits, holdsStatements } from '#ast/decisions.ts';
import { settlingOperator } from '#ast/logical-operands.ts';
import { outermostUse } from '#ast/members.ts';

import type { Condition } from './conditions.ts';

/** The source ranges that run only when the condition holds. */
export function provenRegions(
	{ sourceCode }: BindingIndex,
	{ node: start, holds: outcome }: Condition,
) {
	const regions: Range[] = [];
	const visited = new Set<Variable>();
	collect(start, outcome);
	return regions;

	function collect(expression: ESTree.Node, expected: boolean) {
		let node = expression;
		let holds = expected;
		while (node.parent !== null) {
			const { parent } = node;
			// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Any other parent loses the outcome.
			switch (parent.type) {
				case 'ChainExpression':
				case 'TSNonNullExpression':
				case 'TSAsExpression':
				case 'TSSatisfiesExpression':
				case 'TSTypeAssertion':
				case 'AwaitExpression':
					break;
				case 'UnaryExpression':
					if (parent.operator !== '!') return;
					holds = !holds;
					break;
				case 'LogicalExpression':
					if (parent.operator !== settlingOperator(holds)) return;
					if (parent.left === node) regions.push(parent.right.range);
					break;
				case 'ConditionalExpression':
					if (parent.test === node) {
						const { range } = holds ? parent.consequent : parent.alternate;
						regions.push(range);
					}
					return;
				case 'IfStatement': {
					const { consequent, alternate } = parent;
					const [proven, other] = holds
						? [consequent, alternate]
						: [alternate, consequent];
					if (proven !== null) regions.push(proven.range);
					if (other !== null && alwaysExits(other) && holdsStatements(parent.parent)) {
						regions.push([parent.range[1], parent.parent.range[1]]);
					}
					return;
				}
				case 'WhileStatement':
					if (holds) regions.push(parent.body.range);
					return;
				case 'VariableDeclarator':
					if (
						parent.id.type !== 'Identifier' ||
						parent.parent.type !== 'VariableDeclaration' ||
						parent.parent.kind !== 'const'
					) {
						return;
					}
					for (const variable of sourceCode.getDeclaredVariables(parent)) {
						if (visited.has(variable)) return;
						visited.add(variable);
						for (const { identifier } of readsOf(variable)) {
							collect(outermostUse(identifier), holds);
						}
					}
					return;
				default:
					return;
			}
			node = parent;
		}
	}
}
