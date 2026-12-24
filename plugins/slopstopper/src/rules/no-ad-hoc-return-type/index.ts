import { defineRule, type ESTree, type SourceCode } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { BindingIndex } from '#ast/bindings.ts';
import { statementListVisitor } from '#ast/decisions.ts';
import { globalTypeName } from '#ast/type-aliases.ts';

import { findMisplacedAliases, type LocalAlias } from './collocation.ts';
import { callableSubject, exportedStatement, queriedSubject, type Subject } from './subjects.ts';

interface AliasUse {
	subject: Subject;
	inline: boolean;
}

export const NO_AD_HOC_RETURN_TYPE = defineRule({
	meta: {
		type: 'suggestion',
		docs: {
			description: 'Keep each derived type with the declaration it describes.',
		},
		messages: {
			collocate:
				'Keep `{{alias}}` with the other types derived from `{{name}}`, immediately before its declaration.',
			imported:
				'Import the named type from the module that defines `{{name}}`. If you own that module, declare the type immediately before `{{name}}`. If a third-party library provides no suitable type, you may suppress this diagnostic on this line. Explain why in the suppression comment.',
			global: 'Use a named type for `{{name}}` from its defining API. If the platform API provides no suitable type, you may suppress this diagnostic on this line. Explain why in the suppression comment.',
			inline: 'Give the type derived from `{{name}}` a name immediately before its declaration. Use that name here.',
			adHoc: 'Use a named callable result type. Keep a derived result type immediately before its declaration.',
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		const bindings = new BindingIndex(sourceCode);
		const aliases = new Map<ESTree.TSTypeAliasDeclaration, [AliasUse, ...AliasUse[]]>();
		const statementsByList: (readonly ESTree.Node[])[] = [];
		const returns = new Set<ESTree.TSTypeReference>();
		const reported = new Set<ESTree.Node>();

		return {
			...statementListVisitor(statements => {
				statementsByList.push(statements);
			}),
			TSTypeReference(node) {
				if (
					node.typeName.type === 'Identifier' &&
					node.typeName.name === 'ReturnType' &&
					globalTypeName(sourceCode, node) !== null
				) {
					returns.add(node);
				}
			},
			TSTypeQuery(node) {
				const use = queryUse(sourceCode, node, returns);
				if (use === null) return;

				const { alias, extraction, insideAnnotation, legacy } = use;
				const subject = queriedSubject(bindings, node, legacy);
				if (subject !== null) {
					record(
						alias,
						extraction ?? node,
						subject,
						insideAnnotation && extraction !== null,
					);
				}
			},
			'Program:exit'() {
				for (const node of returns) {
					const alias = callableAlias(node);
					let target = onlyElement(node.typeArguments?.params ?? []);
					while (target?.type === 'TSParenthesizedType') target = target.typeAnnotation;

					if (isAliasParameter(bindings, alias, target)) continue;

					const subject = callableSubject(bindings, target);
					if (subject === null) context.report({ node, messageId: 'adHoc' });
					else record(alias, node, subject, false);
				}

				const local = new Map<ESTree.Node, LocalAlias>();
				for (const [alias, uses] of aliases) {
					const node = exportedStatement(alias);
					const externalUse =
						uses.find(({ subject }) => subject.kind === 'imported') ??
						uses.find(({ subject }) => subject.kind === 'global');
					const external = externalUse?.subject;
					if (typeof external !== 'undefined' && external.kind !== 'local') {
						context.report({
							node,
							messageId: external.kind,
							data: { name: external.name },
						});
						continue;
					}

					const [{ subject }] = uses;
					if (
						subject.kind !== 'local' ||
						uses.some(
							({ subject: candidate }) =>
								candidate.kind !== 'local' || candidate.binding !== subject.binding,
						)
					) {
						continue;
					}

					if (uses.some(({ inline }) => inline)) {
						context.report({
							node,
							messageId: 'inline',
							data: { name: subject.name },
						});
						continue;
					}

					local.set(node, { alias, subject });
				}

				for (const [node, { alias, subject }] of findMisplacedAliases(
					statementsByList,
					local,
				)) {
					context.report({
						node,
						messageId: 'collocate',
						data: {
							alias: alias.id.name,
							name: subject.name,
						},
					});
				}
			},
		};

		function record(
			alias: ESTree.TSTypeAliasDeclaration | null,
			inline: ESTree.Node,
			subject: Subject,
			isInline: boolean,
		) {
			if (alias !== null) {
				const use: AliasUse = { subject, inline: isInline };
				const uses = aliases.get(alias);
				if (typeof uses === 'undefined') aliases.set(alias, [use]);
				else uses.push(use);
				return;
			}

			if (reported.has(inline)) return;

			reported.add(inline);
			if (subject.kind === 'local') {
				context.report({
					node: inline,
					messageId: 'inline',
					data: { name: subject.name },
				});
			} else {
				context.report({
					node: inline,
					messageId: subject.kind,
					data: { name: subject.name },
				});
			}
		}
	},
});

/** Follow any type wrapper to the alias RHS, including conditionals and multiple type arguments. */
function queryUse(
	sourceCode: SourceCode,
	query: ESTree.TSTypeQuery,
	returns: Set<ESTree.TSTypeReference>,
) {
	let child: ESTree.Node = query;
	let extraction: ESTree.TSTypeReference | null = null;
	let insideAnnotation = false;
	let legacy = false;
	while (child.type !== 'Program') {
		const parent: ESTree.Node = child.parent;
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these wrappers change how a query is used.
		switch (parent.type) {
			case 'TSTypeAliasDeclaration':
				return child === parent.typeAnnotation
					? { alias: parent, extraction, insideAnnotation, legacy }
					: null;
			case 'TSTypeParameterDeclaration':
				return null;
			case 'TSTypeAnnotation':
				insideAnnotation = true;
				break;
			case 'TSTypeParameterInstantiation': {
				const wrapper = parent.parent;
				if (
					wrapper.type === 'TSTypeReference' &&
					isCallableExtraction(sourceCode, wrapper)
				) {
					extraction ??= wrapper;
					legacy ||=
						wrapper.typeName.type === 'Identifier' &&
						wrapper.typeName.name === 'ReturnType';
					returns.delete(wrapper);
				}
				break;
			}
			default:
				break;
		}

		child = parent;
	}

	return extraction === null ? null : { alias: null, extraction, insideAnnotation, legacy };
}

function isCallableExtraction(sourceCode: SourceCode, node: ESTree.TSTypeReference) {
	const { typeName } = node;
	if (typeName.type !== 'Identifier') return false;
	switch (typeName.name) {
		case 'ReturnType':
		case 'Parameters':
		case 'ConstructorParameters':
		case 'InstanceType':
			return globalTypeName(sourceCode, node) !== null;
		default:
			return false;
	}
}

/** Preserve named aliases of callable types, including single-argument wrappers such as `Awaited`. */
function callableAlias(reference: ESTree.TSTypeReference) {
	let node: ESTree.Node = reference;
	while (true) {
		const parent: ESTree.Node = node.parent;
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these wrappers can keep the extracted result as the alias's sole type.
		switch (parent.type) {
			case 'TSParenthesizedType':
				node = parent;
				break;
			case 'TSTypeParameterInstantiation':
				if (parent.parent.type !== 'TSTypeReference' || parent.params.length !== 1) {
					return null;
				}

				node = parent.parent;
				break;
			case 'TSTypeAliasDeclaration':
				return parent.typeAnnotation === node ? parent : null;
			default:
				return null;
		}
	}
}

function isAliasParameter(
	bindings: BindingIndex,
	alias: ESTree.TSTypeAliasDeclaration | null,
	target: ESTree.TSType | null,
) {
	if (
		alias === null ||
		target?.type !== 'TSTypeReference' ||
		target.typeName.type !== 'Identifier'
	) {
		return false;
	}

	const binding = bindings.resolve(target.typeName);
	const definition = onlyElement(binding?.defs ?? []);
	const declaration = definition?.node;
	return declaration?.type === 'TSTypeParameter' && declaration.parent === alias.typeParameters;
}
