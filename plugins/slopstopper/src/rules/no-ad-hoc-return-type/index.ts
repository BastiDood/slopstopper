import { defineRule, type ESTree } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { BindingIndex } from '#ast/bindings.ts';

import { type LocalAlias, removeCollocatedAliases } from './collocation.ts';
import { callableSubject, exportedStatement, queriedSubject, type Subject } from './subjects.ts';

interface AliasUse {
	subject: Subject | null;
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
		const aliases = new Map<ESTree.TSTypeAliasDeclaration, AliasUse>();
		const consumed = new WeakSet<ESTree.TSTypeReference>();
		const reported = new WeakSet<ESTree.Node>();

		return {
			TSTypeQuery(node) {
				const use = queryUse(bindings, node, consumed);
				if (use === null) return;

				const { alias, extraction, insideAnnotation, reportUnresolved } = use;
				const subject = queriedSubject(bindings, node, reportUnresolved);
				if (subject !== null) {
					record(
						alias,
						extraction ?? node,
						subject,
						insideAnnotation && extraction !== null,
					);
				}
			},
			'TSTypeReference:exit'(node) {
				if (
					consumed.has(node) ||
					node.typeName.type !== 'Identifier' ||
					node.typeName.name !== 'ReturnType' ||
					!isCallableExtraction(bindings, node)
				) {
					return;
				}

				const alias = callableAlias(node);
				let target = onlyElement(node.typeArguments?.params ?? []);
				while (target?.type === 'TSParenthesizedType') target = target.typeAnnotation;

				if (isAliasParameter(bindings, alias, target)) return;

				const subject = callableSubject(bindings, target);
				if (subject === null) context.report({ node, messageId: 'adHoc' });
				else record(alias, node, subject, false);
			},
			'Program:exit'() {
				const local = new Map<ESTree.Statement, LocalAlias>();
				for (const [alias, { subject, inline }] of aliases) {
					if (subject === null) continue;

					const node = exportedStatement(alias);

					if (subject.kind === 'local' && !inline) local.set(node, { alias, subject });
					else reportUse(node, subject);
				}

				if (local.size === 0) return;

				removeCollocatedAliases(local);
				for (const [node, { alias, subject }] of local) {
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
				const use = aliases.get(alias);
				if (typeof use === 'undefined') aliases.set(alias, { subject, inline: isInline });
				else mergeSubject(use, subject, isInline);
				return;
			}

			if (reported.has(inline)) return;

			reported.add(inline);
			reportUse(inline, subject);
		}

		function reportUse(node: ESTree.Node, subject: Subject) {
			context.report({
				node,
				messageId: subject.kind === 'local' ? 'inline' : subject.kind,
				data: { name: subject.name },
			});
		}
	},
});

/** Imports take precedence over globals. Different local bindings have no single owner. */
function mergeSubject(use: AliasUse, subject: Subject, inline: boolean) {
	const current = use.subject;
	if (current?.kind === 'imported') return;
	switch (subject.kind) {
		case 'imported':
			use.subject = subject;
			return;
		case 'global':
			if (current?.kind !== 'global') use.subject = subject;
			return;
		case 'local':
			if (current?.kind !== 'local') return;
			if (current.binding !== subject.binding) use.subject = null;
			use.inline ||= inline;
	}
}

/** Follow any type wrapper to the alias RHS, including conditionals and multiple type arguments. */
function queryUse(
	bindings: BindingIndex,
	query: ESTree.TSTypeQuery,
	consumed: WeakSet<ESTree.TSTypeReference>,
) {
	let child: ESTree.Node = query;
	let extraction: ESTree.TSTypeReference | null = null;
	let insideAnnotation = false;
	let reportUnresolved = false;
	while (child.type !== 'Program') {
		const parent: ESTree.Node = child.parent;
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these wrappers change how a query is used.
		switch (parent.type) {
			case 'TSTypeAliasDeclaration':
				return child === parent.typeAnnotation
					? { alias: parent, extraction, insideAnnotation, reportUnresolved }
					: null;
			case 'TSTypeParameterDeclaration':
				return null;
			case 'TSTypeAnnotation':
				insideAnnotation = true;
				break;
			case 'TSTypeParameterInstantiation': {
				const wrapper = parent.parent;
				if (wrapper.type === 'TSTypeReference' && isCallableExtraction(bindings, wrapper)) {
					extraction ??= wrapper;
					reportUnresolved ||=
						wrapper.typeName.type === 'Identifier' &&
						wrapper.typeName.name === 'ReturnType';
					consumed.add(wrapper);
				}
				break;
			}
			default:
				break;
		}

		child = parent;
	}

	return extraction === null
		? null
		: { alias: null, extraction, insideAnnotation, reportUnresolved };
}

function isCallableExtraction(bindings: BindingIndex, { typeName }: ESTree.TSTypeReference) {
	if (typeName.type !== 'Identifier') return false;
	switch (typeName.name) {
		case 'ReturnType':
		case 'Parameters':
		case 'ConstructorParameters':
		case 'InstanceType': {
			const variable = bindings.resolve(typeName);
			return variable === null || variable.defs.length === 0;
		}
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
