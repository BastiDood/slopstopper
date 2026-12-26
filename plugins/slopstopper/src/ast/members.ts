import type { ESTree } from '@oxlint/plugins';

/** Whether a call or member access can short-circuit through an optional link on its receiver path. */
export function hasOptionalLink(node: ESTree.Expression | ESTree.Super): boolean {
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only calls and member accesses form the links of a chain.
	switch (node.type) {
		case 'CallExpression':
			return node.optional || hasOptionalLink(node.callee);
		case 'MemberExpression':
			return node.optional || hasOptionalLink(node.object);
		case 'TSNonNullExpression':
			return hasOptionalLink(node.expression);
		default:
			return false;
	}
}

/**
 * Whether a member is the callee of a call or the tag of a tagged template, so that it reads a method. Expects the
 * outermost wrapper around the member (see `outermostWrapper`).
 */
export function isCallee(wrapper: ESTree.Node) {
	const { parent } = wrapper;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only direct calls and tags preserve the method receiver.
	switch (parent?.type) {
		case 'CallExpression':
			return parent.callee === wrapper;
		case 'TaggedTemplateExpression':
			return parent.tag === wrapper;
		default:
			return false;
	}
}

/** The call whose callee is a node, or `null` when the node is used in any other way. */
export function callOf(callee: ESTree.Node) {
	const { parent } = callee;
	return parent?.type === 'CallExpression' && parent.callee === callee ? parent : null;
}

/**
 * The outermost of the TypeScript assertions around an identifier (see `outermostWrapper`), or the identifier itself
 * when none wraps it. An optional chain never wraps a bare identifier.
 */
export function outermostUse(identifier: ESTree.Node) {
	const { parent } = identifier;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only TypeScript assertions wrap an identifier without changing its value, so `default` covers the rest.
	switch (parent?.type) {
		case 'TSNonNullExpression':
		case 'TSAsExpression':
		case 'TSSatisfiesExpression':
		case 'TSTypeAssertion':
			return outermostWrapper(parent);
		default:
			return identifier;
	}
}

/** Whether a name starts a type query, as `x` in `typeof x` or `typeof x.y`. */
export function isTypeQueryName(name: ESTree.Node) {
	let node = name;
	while (node.parent?.type === 'TSQualifiedName' && node.parent.left === node) node = node.parent;
	return node.parent?.type === 'TSTypeQuery';
}

/**
 * The outermost of the wrappers around an expression that do not change the `this` that a call through them sees, or
 * the expression itself when nothing wraps it.
 */
export function outermostWrapper(node: ESTree.Expression): ESTree.Expression {
	const { parent } = node;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only a few of the several hundred node types matter, so `default` covers the rest.
	switch (parent.type) {
		case 'ChainExpression':
		case 'TSNonNullExpression':
		case 'TSAsExpression':
		case 'TSSatisfiesExpression':
		case 'TSTypeAssertion':
			return outermostWrapper(parent);
		default:
			return node;
	}
}

/**
 * Whether a member is assigned, updated, deleted, or bound by a pattern or a `for` head. Expects the outermost wrapper
 * around the member (see `outermostWrapper`).
 */
export function isWriteTarget(child: ESTree.Expression) {
	const { parent } = child;
	// oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Only a few of the several hundred node types write a member, so `default` covers the rest.
	switch (parent.type) {
		case 'AssignmentExpression':
		case 'AssignmentPattern':
		case 'ForInStatement':
		case 'ForOfStatement':
			return parent.left === child;
		case 'UpdateExpression':
		case 'ArrayPattern':
		case 'RestElement':
			return true;
		case 'UnaryExpression':
			return parent.operator === 'delete';
		case 'Property':
			return parent.parent.type === 'ObjectPattern' && parent.value === child;
		default:
			return false;
	}
}
