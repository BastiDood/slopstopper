import type { ESTree, SourceCode } from '@oxlint/plugins';

import { assertDefined } from '#assert.ts';

/** An opaque handle to a TypeScript AST node. */
interface Node {
	readonly kind: number;
}

/** An opaque handle to a TypeScript signature. */
interface Signature {
	readonly declaration?: Node;
}

/** TypeScript's representation of a bigint literal's value. */
interface PseudoBigInt {
	readonly negative: boolean;
	readonly base10Value: string;
}

/** An opaque handle to a TypeScript source file. */
interface SourceFile {
	readonly fileName: string;
}

/** A TypeScript node that may have a name, such as the interface that declares a method. */
interface NamedNode {
	/** The name of a declaration; absent on unnamed nodes. Its `text` is absent when the name is no identifier. */
	readonly name?: { readonly text?: string };
}

/** A modifier keyword of a TypeScript declaration, such as `readonly`. */
interface Modifier {
	readonly getText: () => string;
}

/** A TypeScript node that declares a symbol, with the node that holds it, its source file, and its modifiers. */
interface Declaration {
	readonly parent: NamedNode;
	readonly getSourceFile: () => SourceFile;
	/** The modifier keywords of a declaration that can carry them; absent on other declarations. */
	readonly modifiers?: readonly Modifier[];
}

/** An opaque handle to a TypeScript symbol, such as a property of a type. */
interface TypeSymbol {
	readonly name: string;
	readonly getDeclarations: () => readonly Declaration[] | undefined;
}

/** An index signature of a type: the key type it takes, and whether it is read-only. */
interface IndexInfo {
	readonly keyType: Type;
	readonly isReadonly: boolean;
}

/** The members of TypeScript's `Type` that the rules read. Every other member stays opaque. */
export interface Type {
	/** The member types of a union or an intersection; absent on other types. */
	readonly types?: readonly Type[];
	/** The value of a literal type; absent on other types. */
	readonly value?: string | number | PseudoBigInt;
	readonly isUnion: () => boolean;
	readonly isIntersection: () => boolean;
	readonly isTypeParameter: () => boolean;
}

/** The members of TypeScript's `TypeChecker` that the rules call, all public in the TypeScript API. */
export interface TypeChecker {
	readonly getTypeAtLocation: (node: Node) => Type;
	readonly getSignatureFromDeclaration: (node: Node) => Signature | undefined;
	readonly getReturnTypeOfSignature: (signature: Signature) => Type;
	readonly getAwaitedType: (type: Type) => Type | undefined;
	readonly isArrayType: (type: Type) => boolean;
	readonly isTupleType: (type: Type) => boolean;
	readonly getBaseConstraintOfType: (type: Type) => Type | undefined;
	readonly isTypeAssignableTo: (source: Type, target: Type) => boolean;
	readonly getPropertyOfType: (type: Type, name: string) => TypeSymbol | undefined;
	readonly getTypeOfSymbol: (symbol: TypeSymbol) => Type;
	readonly getIndexInfosOfType: (type: Type) => readonly IndexInfo[];
	readonly getStringLiteralType: (value: string) => Type;
	readonly getNumberLiteralType: (value: number) => Type;
	/** A type without `null` and `undefined`. */
	readonly getNonNullableType: (type: Type) => Type;
	readonly getSymbolAtLocation: (node: Node) => TypeSymbol | undefined;
	readonly getStringType: () => Type;
	readonly getNumberType: () => Type;
	readonly getBooleanType: () => Type;
	readonly getBigIntType: () => Type;
	readonly getESSymbolType: () => Type;
	readonly getNullType: () => Type;
	readonly getUndefinedType: () => Type;
	readonly getUnknownType: () => Type;
	readonly getNonPrimitiveType: () => Type;
	readonly getNeverType: () => Type;
}

/** The map from the ESTree nodes of the file to their TypeScript nodes, which typescript-eslint provides. */
interface NodeMap {
	readonly get: (node: ESTree.Node) => Node | undefined;
}

/** The members of TypeScript's `Program` that the rules call, all public in the TypeScript API. */
interface Program {
	readonly getTypeChecker: () => TypeChecker;
	readonly isSourceFileDefaultLibrary: (file: SourceFile) => boolean;
}

/** The members of typescript-eslint's `parserServices` that resolve ESTree nodes to TypeScript types. */
interface ParserServices {
	readonly program: Program;
	readonly esTreeNodeToTSNodeMap: NodeMap;
}

/** The linted program, its type checker, and the map from ESTree nodes to TypeScript nodes. */
export interface TypeServices {
	readonly program: Program;
	readonly checker: TypeChecker;
	readonly nodeMap: NodeMap;
}

/**
 * The type services of the file when the linter provides TypeScript's program (typescript-eslint's `parserServices`),
 * otherwise `null`. Oxlint's JS plugins and ESLint without a TypeScript project provide none. Call it once per file.
 */
export function typeServicesOf({ parserServices: { program, esTreeNodeToTSNodeMap } }: SourceCode) {
	if (
		typeof program !== 'object' ||
		program === null ||
		!('getTypeChecker' in program) ||
		typeof program.getTypeChecker !== 'function' ||
		typeof esTreeNodeToTSNodeMap !== 'object' ||
		esTreeNodeToTSNodeMap === null ||
		!('get' in esTreeNodeToTSNodeMap) ||
		typeof esTreeNodeToTSNodeMap.get !== 'function'
	) {
		return null;
	}

	// The checks confirm only the two entry points. The plugin declares the rest of their API itself so that it
	// imports neither `typescript` nor `@typescript-eslint/utils`, and trusts typescript-eslint to provide it as declared.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Oxlint types `parserServices` as an untyped record.
	const { program: typedProgram, esTreeNodeToTSNodeMap: nodeMap } = {
		program,
		esTreeNodeToTSNodeMap,
	} as ParserServices;
	return { program: typedProgram, checker: typedProgram.getTypeChecker(), nodeMap };
}

/**
 * Whether a type is `never` or a top type such as `any` or `unknown`. Only `never` is assignable to `never`, and only
 * top types accept `unknown`, so these assignability checks tell them apart without TypeScript's `TypeFlags`.
 */
export function isNeverOrTopType(checker: TypeChecker, type: Type) {
	return (
		checker.isTypeAssignableTo(type, checker.getNeverType()) ||
		checker.isTypeAssignableTo(checker.getUnknownType(), type)
	);
}

/**
 * Whether the type checker resolves a member to one of the default library: every declaration of the member sits in a
 * default library file, inside an interface whose name `isReceiver` accepts. A union receiver resolves to the declarations
 * of every member. A member of a user-defined type, or of an `any` receiver, does not count.
 */
export function isDefaultLibraryMember(
	services: TypeServices,
	isReceiver: (name: string) => boolean,
	property: ESTree.Node,
) {
	const { program } = services;
	const declarations = symbolAtLocation(services, property)?.getDeclarations() ?? [];
	return (
		declarations.length > 0 &&
		declarations.every(declaration => {
			const name = declaration.parent.name?.text;
			return (
				typeof name === 'string' &&
				isReceiver(name) &&
				program.isSourceFileDefaultLibrary(declaration.getSourceFile())
			);
		})
	);
}

/** The type of an ESTree node, or `null` when the node has no TypeScript counterpart. */
export function typeAtLocation({ nodeMap, checker }: TypeServices, node: ESTree.Node) {
	const tsNode = nodeMap.get(node);
	return typeof tsNode === 'undefined' ? null : checker.getTypeAtLocation(tsNode);
}

/** The return type of a runtime function's own signature. */
export function returnTypeOf(
	{ nodeMap, checker }: TypeServices,
	node: ESTree.Function | ESTree.ArrowFunctionExpression,
) {
	const tsNode = nodeMap.get(node);
	if (typeof tsNode === 'undefined') return null;

	const signature = checker.getSignatureFromDeclaration(tsNode);
	return typeof signature === 'undefined' ? null : checker.getReturnTypeOfSignature(signature);
}

/** The symbol that an ESTree node names, or `null` when the node has no TypeScript counterpart or names no symbol. */
export function symbolAtLocation({ nodeMap, checker }: TypeServices, node: ESTree.Node) {
	const tsNode = nodeMap.get(node);
	return typeof tsNode === 'undefined' ? null : (checker.getSymbolAtLocation(tsNode) ?? null);
}

/**
 * Whether an assignment can write a key of a type. The key is either a property that every member writes (see
 * `writableInEveryMember`), or it fits an index signature that is not read-only. A numeric key also fits a `number`
 * index signature. The public checker API does not expose a `Readonly<T>` behind an alias or nested in another type, a
 * property from `as const`, or a getter without a setter. Those count as writable. It also does not expose a mapped type
 * that removes `readonly`. Its keys count as read-only.
 */
export function isWritableKey(checker: TypeChecker, type: Type, key: string) {
	const property = checker.getPropertyOfType(type, key);
	if (typeof property !== 'undefined') {
		return writableInEveryMember(checker, type, key, checker.getTypeOfSymbol(property));
	}

	const keyTypes = keyTypesOf(checker, key);
	return checker
		.getIndexInfosOfType(type)
		.some(
			({ keyType: accepted, isReadonly }) =>
				!isReadonly &&
				keyTypes.some(keyType => checker.isTypeAssignableTo(keyType, accepted)),
		);
}

/**
 * Whether every member of a type declares a key without a `readonly` modifier. Each member's key type must also take
 * `whole`, the key's type across the type. A declaration narrows a union variable to the members that its base literal
 * fits. An assigned value that fits the union can still miss the key type of that member. For example, `b: 2` misses
 * `{ b?: string } | { b: number }` once a base `{}` narrows to the first member. A member that takes the key only
 * through an index signature fails too. Its value type can reject the assigned value.
 */
function writableInEveryMember(checker: TypeChecker, type: Type, key: string, whole: Type) {
	return unionMembers(type).every(member => {
		const own = checker.getPropertyOfType(member, key);
		if (typeof own === 'undefined') return false;

		const declarations = own.getDeclarations();
		return (
			declarations?.some(declaration => isReadonlyDeclaration(declaration)) !== true &&
			checker.isTypeAssignableTo(whole, checker.getTypeOfSymbol(own))
		);
	});
}

/** The members of a union type, or the type itself when it is no union. */
export function unionMembers(type: Type) {
	return type.isUnion() ? assertDefined(type.types) : [type];
}

/** Whether a declaration carries a `readonly` modifier. Its text stays stable across TypeScript versions. Its syntax kind does not. */
function isReadonlyDeclaration({ modifiers }: Declaration) {
	return modifiers?.some(modifier => modifier.getText() === 'readonly') === true;
}

/** The literal types that an index signature can take a key as: its string, and its number when the key is numeric. */
function keyTypesOf(checker: TypeChecker, key: string) {
	const keyTypes = [checker.getStringLiteralType(key)];
	const numeric = Number(key);
	if (String(numeric) === key) keyTypes.push(checker.getNumberLiteralType(numeric));
	return keyTypes;
}
