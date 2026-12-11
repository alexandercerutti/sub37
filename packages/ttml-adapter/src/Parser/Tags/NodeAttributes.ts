/**
 * This file contains the contexts for when a Node is parsed, processed
 * and inserted inside the document tree.
 */

import type { Scope } from "../Scope/Scope.js";
import type { Visitor } from "./visitor.js";

// ************************ //
// *** NODES ATTRIBUTES *** //
// ************************ //

const nodeAttributesSymbol = Symbol("nodeAttributesSymbol");

export enum NodeAttributes {
	NO_ATTRS /************/ = 0b000,
	IGNORED /*************/ = 0b001,
	NO_SCOPE_CREATION /***/ = 0b010,
	CONSUMED /************/ = 0b100,
}

export interface NodeWithAttributes {
	[nodeAttributesSymbol]: NodeAttributes;
}

export function isNodeIgnored(
	node: NodeWithAttributes,
): node is NodeAttributes & { [nodeAttributesSymbol]: NodeAttributes.IGNORED } {
	return Boolean(node[nodeAttributesSymbol] & NodeAttributes.IGNORED);
}

/**
 * Consumed nodes have already been used to generate CUEs.
 */
export function isNodeConsumed(node: NodeWithAttributes): boolean {
	return Boolean(node[nodeAttributesSymbol] & NodeAttributes.CONSUMED);
}

/**
 * Non-content-module elements (region, layout, styling, animation, etc.)
 * do not always contribute timing or context. When they don't, no scope is
 * created for them — they inherit the current treeScope as a borrowed reference.
 *
 * Created scopes need to be explicitly popped when the closing tag is reached.
 * A node owns a scope only when it has NO flags set — IGNORED nodes and
 * NO_SCOPE_CREATION nodes both borrow their scope and must never pop.
 */
export function isNodeOwningScope(node: NodeWithAttributes): boolean {
	return node[nodeAttributesSymbol] === NodeAttributes.NO_ATTRS;
}

export function createNodeWithAttributes<NodeType extends object>(
	node: NodeType,
	attributes: NodeAttributes,
): NodeType & NodeWithAttributes {
	return Object.create(node, {
		[nodeAttributesSymbol]: {
			value: attributes,
			writable: true,
		},
	});
}

export function appendNodeAttributes<NodeType extends object>(
	node: NodeType & NodeWithAttributes,
	attributes: NodeAttributes,
): NodeType & NodeWithAttributes {
	if (typeof node[nodeAttributesSymbol] === "undefined") {
		throw new Error("Cannot add attributes to node that has none.");
	}

	node[nodeAttributesSymbol] ^= attributes;
	return node;
}

// ******************* //
// *** NODES SCOPE *** //
// ******************* //

export const nodeScopeSymbol = Symbol("nodeScopeSymbol");

export interface NodeWithScope {
	[nodeScopeSymbol]: Scope;
}

export function createNodeWithScope<NodeType extends object>(
	node: NodeType,
	scope: Scope,
): NodeType & NodeWithScope {
	return Object.create(node, {
		[nodeScopeSymbol]: {
			value: scope,
		},
	});
}

// ******************************* //
// *** NODES DESTINATION MATCH *** //
// ******************************* //

export const nodeMatchSymbol = Symbol("nodeMatchSymbol");

export interface NodeWithDestinationMatch {
	[nodeMatchSymbol]?: Visitor;
}

export function createNodeWithDestinationMatch<NodeType extends object>(
	node: NodeType,
	destination: Visitor,
): NodeType & NodeWithDestinationMatch {
	return Object.create(node, {
		[nodeMatchSymbol]: {
			value: destination,
		},
	});
}

export function isNodeMatched(node: object): boolean {
	return nodeMatchSymbol in node;
}
