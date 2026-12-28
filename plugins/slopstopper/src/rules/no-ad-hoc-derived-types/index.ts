import { defineRule, type ESTree } from '@oxlint/plugins';

import { onlyElement } from '#arrays.ts';
import { BindingIndex } from '#ast/bindings.ts';

import { type LocalAlias, removeCollocatedAliases } from './collocation.ts';
import { callableSubject, exportedStatement, queriedSubject, type Subject } from './subjects.ts';

export const NO_AD_HOC_DERIVED_TYPES = defineRule({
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
			global: 'Use a named type from the defining API for `{{name}}`.',
			unnamed:
				'Use an explicit named type instead of deriving one from a value without a standalone declaration.',
			multiple:
				'Name each derived type immediately before its value declaration. Combine the named types here.',
			inline: 'Give the type derived from `{{name}}` a name immediately before its declaration. Use that name here.',
			adHoc: 'Use a named callable result type. Keep a derived result type immediately before its declaration.',
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		const bindings = new BindingIndex(sourceCode);
		// A `null` entry means the alias has no single owning statement.
		const local = new Map<ESTree.Statement, LocalAlias | null>();
		const consumed = new WeakSet<ESTree.TSTypeReference>();

		return {
			TSTypeQuery(node) {
				const alias = queryAlias(node, consumed);
				const subject = queriedSubject(bindings, node);
				if (subject === null) context.report({ node, messageId: 'unnamed' });
				else record(alias, node, subject);
			},
			'TSTypeReference:exit'(node) {
				const name = returnTypeName(node);
				if (name === null || consumed.has(node)) return;

				const binding = bindings.resolve(name);
				if (binding !== null && binding.defs.length > 0) return;

				const alias = callableAlias(node);
				let target = onlyElement(node.typeArguments?.params ?? []);
				while (target?.type === 'TSParenthesizedType') target = target.typeAnnotation;

				if (isAliasParameter(bindings, alias, target)) return;

				const subject = callableSubject(bindings, target);
				if (subject === null) context.report({ node, messageId: 'adHoc' });
				else record(alias, node, subject);
			},
			'Program:exit'() {
				if (local.size === 0) return;

				removeCollocatedAliases(local);
				for (const [node, use] of local) {
					if (use === null) {
						context.report({ node, messageId: 'multiple' });
						continue;
					}

					context.report({
						node,
						messageId: 'collocate',
						data: {
							alias: use.alias.id.name,
							name: use.subject.name,
						},
					});
				}
			},
		};

		function record(
			alias: ESTree.TSTypeAliasDeclaration | null,
			inline: ESTree.Node,
			subject: Subject,
		) {
			if (alias === null || subject.kind !== 'local') {
				context.report({
					node: inline,
					messageId: subject.kind === 'local' ? 'inline' : subject.kind,
					data: { name: subject.name },
				});
				return;
			}

			const node = exportedStatement(alias);
			const current = local.get(node);
			if (typeof current === 'undefined') {
				local.set(node, { alias, subject });
			} else if (current !== null && current.subject.owner !== subject.owner) {
				local.set(node, null);
			}
		}
	},
});

/** Nested annotations and generic constraints are uses, even inside a named alias. */
function queryAlias(query: ESTree.TSTypeQuery, consumed: WeakSet<ESTree.TSTypeReference>) {
	let child: ESTree.Node = query;
	let inline = false;
	while (child.type !== 'Program') {
		const parent: ESTree.Node = child.parent;
		// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only these wrappers change how a query is used.
		switch (parent.type) {
			case 'TSTypeAliasDeclaration':
				return !inline && child === parent.typeAnnotation ? parent : null;
			case 'TSTypeParameterDeclaration':
			case 'TSTypeAnnotation':
				// Continue through signatures so an enclosing `ReturnType` does not report twice.
				inline = true;
				break;
			case 'TSTypeReference':
				if (returnTypeName(parent) !== null) consumed.add(parent);
				break;
			default:
				break;
		}
		child = parent;
	}
	return null;
}

function returnTypeName({ typeName }: ESTree.TSTypeReference) {
	return typeName.type === 'Identifier' && typeName.name === 'ReturnType' ? typeName : null;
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

	const definition = bindings.onlyDefinition(target.typeName);
	const declaration = definition?.node;
	return declaration?.type === 'TSTypeParameter' && declaration.parent === alias.typeParameters;
}
