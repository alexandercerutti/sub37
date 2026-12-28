import { MissingContentError, CueNode, BaseAdapter } from "@sub37/adapter-utils";
import type { ParseGenerator } from "@sub37/adapter-utils";
import { Tokenizer } from "./Parser/Tokenizer.js";
import { createScope } from "./Parser/Scope/Scope.js";
import type { Scope, ContextFactory } from "./Parser/Scope/Scope.js";
import { createTimeContext } from "./Parser/Scope/TimeContext.js";
import {
	createStyleContainerContext,
	extractStyleAttributes,
	readScopeStyleContainerContext,
} from "./Parser/Scope/StyleContainerContext.js";
import type {
	StyleContainerContextState,
	TTMLStyle,
} from "./Parser/Scope/StyleContainerContext.js";
import type { RegionContainerContextState } from "./Parser/Scope/RegionContainerContext.js";
import {
	createRegionContainerContext,
	readScopeRegionContext,
} from "./Parser/Scope/RegionContainerContext.js";
import { parseCue } from "./Parser/parseCue.js";
import { createDocumentContext, readScopeDocumentContext } from "./Parser/Scope/DocumentContext.js";
import { Token, TokenType } from "./Parser/Token.js";
import type { UniquelyAnnotatedNode } from "./Parser/namespaces/xml/id.js";
import { isUniquelyAnnotatedNode, generateSyntheticId } from "./Parser/namespaces/xml/id.js";
import { NodeTree } from "./Parser/Tags/NodeTree.js";
import type { NodeWithRelationship } from "./Parser/Tags/NodeTree.js";
import {
	createTemporalActiveContext,
	readScopeTemporalActiveContext,
} from "./Parser/Scope/TemporalActiveContext.js";
import { createVisitor } from "./Parser/Tags/visitor.js";
import { RepresentationTree } from "./Parser/Tags/RepresentationTree.js";
import {
	AnimationFactory,
	createAnimationContainerContext,
	createAnimationFactory,
	readScopeAnimationContext,
} from "./Parser/Scope/AnimationContainerContext.js";
import { createErrorContext, readScopeErrorContext } from "./Parser/Scope/ErrorContext.js";
import type {
	NodeWithAttributes,
	NodeWithDestinationMatch,
	NodeWithScope,
} from "./Parser/Tags/NodeAttributes.js";
import {
	appendNodeAttributes,
	createNodeWithAttributes,
	createNodeWithDestinationMatch,
	createNodeWithScope,
	isNodeConsumed,
	isNodeIgnored,
	isNodeMatched,
	isNodeOwningScope,
	NodeAttributes,
	nodeMatchSymbol,
	nodeScopeSymbol,
} from "./Parser/Tags/NodeAttributes.js";

/**
 * @see https://www.w3.org/TR/2018/REC-ttml2-20181108/#element-vocab-group-table
 */

const BLOCK_CLASS_ELEMENT = ["div", "p"] as const;
type BLOCK_CLASS_ELEMENT = typeof BLOCK_CLASS_ELEMENT;

function isBlockClassElement(content: string): content is BLOCK_CLASS_ELEMENT[number] {
	return BLOCK_CLASS_ELEMENT.includes(content as BLOCK_CLASS_ELEMENT[number]);
}

// For possible future purposes
// const INLINE_CLASS_ELEMENT = ["span", "br"] as const;
// type INLINE_CLASS_ELEMENT = typeof INLINE_CLASS_ELEMENT;

// function isInlineClassElement(content: string): content is INLINE_CLASS_ELEMENT[number] {
// 	return INLINE_CLASS_ELEMENT.includes(content as INLINE_CLASS_ELEMENT[number]);
// }

// <br /> omitted on purpose, as it doesn't accept needed any property
const CONTENT_MODULE_ELEMENTS = ["div", "p", "span", "body"] as const;
type CONTENT_MODULE_ELEMENTS = typeof CONTENT_MODULE_ELEMENTS;

function isContentModuleElement(content: string): content is CONTENT_MODULE_ELEMENTS[number] {
	return CONTENT_MODULE_ELEMENTS.includes(content as CONTENT_MODULE_ELEMENTS[number]);
}

const LAYOUT_CLASS_ELEMENT = ["region"] as const;
type LAYOUT_CLASS_ELEMENT = typeof LAYOUT_CLASS_ELEMENT;

function isLayoutClassElement(content: string): content is LAYOUT_CLASS_ELEMENT[number] {
	return LAYOUT_CLASS_ELEMENT.includes(content as LAYOUT_CLASS_ELEMENT[number]);
}

export default class TTMLAdapter extends BaseAdapter {
	public static override get supportedType() {
		return "application/ttml+xml";
	}

	public override *parse(rawContent: string): ParseGenerator {
		if (!rawContent) {
			return [
				{
					error: new MissingContentError(),
					failedChunk: "",
					isCritical: true,
				},
			];
		}

		let cues: CueNode[] = [];
		const rootScope: Scope = createScope(
			//
			undefined,
			createErrorContext(),
		);

		const errorContext = readScopeErrorContext(rootScope)!;
		const onErrorReport = (error: Error) => errorContext.report(error, false);

		let treeScope: Scope | undefined = rootScope;

		const nodeTree = new NodeTree<
			Token & NodeWithAttributes & NodeWithScope & NodeWithDestinationMatch
		>();
		const tokenizer = new Tokenizer(rawContent, onErrorReport);

		let token: Token | null = null;
		const rootVisitor = createVisitor(RepresentationTree);

		while ((token = tokenizer.nextToken())) {
			if (!treeScope) {
				yield [
					{
						error: new Error(
							`Tree scope became undefined. This is an internal error that should not happen. Please report it. The error happened after token ${token.content} at offset ${token.position.offset} (line ${token.position.line}, column ${token.position.column}).`,
						),
						isCritical: true,
						failedChunk: `element: ${token.content} at offset ${token.position.offset} (line ${token.position.line}, column ${token.position.column})`,
					},
				];

				break;
			}

			const pendingErrors = errorContext.errors;

			if (pendingErrors.length) {
				yield pendingErrors.map(({ error, critical: isCritical, currentTokenOffset }) => {
					const failedChunk =
						rawContent
							.substring(currentTokenOffset, currentTokenOffset + 50)
							.replace(/\s+/g, " ")
							.trimStart() + "...";

					return {
						error,
						isCritical,
						failedChunk,
					};
				});
			}

			if (errorContext.hasCriticalError) {
				break;
			}

			errorContext.setTokenPosition(token.position.offset);

			switch (token.type) {
				case TokenType.STRING: {
					if (!nodeTree.currentNode) {
						continue;
					}

					if (isNodeIgnored(nodeTree.currentNode.content)) {
						continue;
					}

					// Treating strings as Anonymous spans
					const destinationMatch = nodeTree.currentNode.content[nodeMatchSymbol]!.match("span");

					if (!destinationMatch) {
						continue;
					}

					/**
					 * Respecting [associate region] rule number 3 from the ISD (Intermediate Synchronic Document)
					 * construction step. Elements should be traversed in the post-order manner and check if an element
					 * is associated with a region. This means that an anonymous span is placed right above an element
					 * that flows into a region, it has to be pruned (or ignored, in this case).
					 */

					const temporalActiveContext = readScopeTemporalActiveContext(treeScope);

					if (!isDefaultRegionActive(treeScope) && !temporalActiveContext?.region) {
						errorContext.report(
							new Error(
								`Element '${token.content}' is not flowing into any region and default region is not active. Ignored.`,
							),
							false,
						);

						nodeTree.track(
							createNodeWithAttributes(
								createNodeWithScope(token, rootScope),
								NodeAttributes.IGNORED,
							),
						);

						break;
					}

					/**
					 * Creating a new scope to allow
					 * anonymous spans to access to parents
					 * `timeContainer`. On their own, they do
					 * not specify any timing detail.
					 */

					const localScope = createScope(
						treeScope,
						createTimeContext("span", {
							timeContainer: undefined,
						}),
					);

					nodeTree.track(
						createNodeWithAttributes(
							createNodeWithScope(token, localScope),
							NodeAttributes.NO_ATTRS,
						),
					);
					break;
				}

				case TokenType.START_TAG: {
					if (nodeTree.currentNode && isNodeIgnored(nodeTree.currentNode.content)) {
						continue;
					}

					const destinationMatch = (
						nodeTree.currentNode?.content[nodeMatchSymbol] ?? rootVisitor
					).match(token.content);

					if (!destinationMatch) {
						/**
						 * Even if token does not respect it parent relatioship,
						 * we still add it to the queue to mark its end later.
						 *
						 * We don't want to track it inside the tree, instead,
						 * because we are going to ignore it.
						 */

						nodeTree.push(
							createNodeWithAttributes(
								createNodeWithScope(token, rootScope),
								NodeAttributes.IGNORED,
							),
						);
						continue;
					}

					if (token.content === "tt") {
						rootScope.addContexts(
							createDocumentContext(nodeTree, token.attributes || {}),
							createTimeContext(token.content, {
								// Default data. Will result in an infinite duration.
								begin: "0s",
							}),
						);

						nodeTree.push(
							createNodeWithAttributes(
								createNodeWithScope(
									createNodeWithDestinationMatch(token, destinationMatch),
									rootScope,
								),
								NodeAttributes.NO_SCOPE_CREATION,
							),
						);

						continue;
					}

					/**
					 * Region completion will happen in the END_TAG, if not ignored.
					 */
					if (isLayoutClassElement(token.content)) {
						const { currentNode } = nodeTree;
						const isParentLayout = isLayoutElement(currentNode);

						if (isParentLayout) {
							if (!isUniquelyAnnotatedNode(token.attributes)) {
								errorContext.report(
									new Error("Region element has no 'xml:id' attribute. Ignored."),
									false,
								);

								nodeTree.push(
									createNodeWithAttributes(
										createNodeWithScope(
											createNodeWithDestinationMatch(token, destinationMatch),
											rootScope,
										),
										NodeAttributes.IGNORED,
									),
								);
								continue;
							}
						} else {
							if (isInlineRegionConflicting(treeScope)) {
								errorContext.report(
									new Error("Found an inline region flowing into an out-of-line region. Ignored."),
									false,
								);

								appendNodeAttributes(currentNode.content, NodeAttributes.IGNORED);
								nodeTree.push(
									createNodeWithAttributes(
										createNodeWithScope(
											createNodeWithDestinationMatch(token, destinationMatch),
											rootScope,
										),
										NodeAttributes.IGNORED,
									),
								);
								continue;
							}
						}
					}

					/**
					 * *****************************************************************
					 * *** IMPORTANT CONCEPT KNOWLEDGE AHEAD - PLEASE READ CAREFULLY ***
					 * *****************************************************************
					 *
					 * ISD (Intermediary Synchronic Document) construction is a process TTML standard
					 * defines as the duplication and replication of elements for each active region.
					 *
					 * [construct intermediate document] (11.3.1.3) procedure replicates the whole subtree
					 * after <body> for each active region.
					 *
					 * This means that some elements are always shared.
					 * We are not strictly following the ISD construction procedure, but achieving
					 * the same result.
					 *
					 * ========
					 *
					 * [associate region] (11.3.1.3) procedure defines, on it's 3rd and 4th rules, how an
					 * element should be associated with a region:
					 *
					 * > 3. if the element contains a descendant element that specifies a region attribute
					 * > [...], then the element is associated with the region referenced by that attribute;
					 * >
					 * > 4. if a default region was implied (due to the absence of any region element),
					 * > then the element is associated with the default region;
					 *
					 * The reason for the third point to exist, can be described with an example like follows:
					 * imagine to have tree with a deep <span> that flows into a region and no parent above
					 * flowing into a region.
					 *
					 * We would end up with the span to get pruned because parent doesn't have
					 * a region and would therefore get pruned itself.
					 *
					 * This implementation uses linear tree parsing, one element after the other, without
					 * building an actual ISD. This prevents us to understand if any element, except inline
					 * elements (`span`s and `br`s), will get pruned or replicated under a certain region without
					 * doing multiple iterations back and forth through the elements hierarchy.
					 *
					 * **HOWEVER**
					 *
					 * Rules 3 and 4 also implicitly mean that a parent can get ignored as well if it has no
					 * children at all, because they have been already pruned. And **this** is where we act.
					 *
					 * We can only reach the bottom of each cue to have pruning details.
					 * Pruning all the inline elements, will cause a parent to get pruned as well (which, in
					 * our case, corresponds to ignoring the elements or not using it).
					 *
					 * I really hope this is clear, because it took me a while to figure it out and I reworked
					 * this paragraph multiple times – yes, I couldn't understand it either when reading it again
					 * after a while.
					 */

					/**
					 * Checking if there's a region collision between a parent and a children.
					 * Regions will be evaluated when its end tag is received.
					 */

					if (destinationMatch.matchesAttribute("region") && token.attributes["region"]) {
						if (
							isDefaultRegionActive(treeScope) ||
							flowingIntoRegionConflicts(token.attributes["region"], treeScope)
						) {
							errorContext.report(
								new Error(
									`Element '${token.content}' is assigned to region '${token.attributes["region"]}' but either default region is active or this element is already flowing in a different region. Ignored.`,
								),
								false,
							);

							nodeTree.push(
								createNodeWithAttributes(
									createNodeWithScope(
										createNodeWithDestinationMatch(token, destinationMatch),
										rootScope,
									),
									NodeAttributes.IGNORED,
								),
							);

							continue;
						}
					}

					// ************************************* //
					// *** VALID NODE CONFIRMATION POINT *** //
					// ************************************* //

					const contextsList: ContextFactory[] = [];

					/**
					 * Using "begin" because if an element supports it,
					 * it must support "end" and "dur" as well.
					 *
					 * A time context should always get created because we
					 * might have an element with `timeContainer` attribute
					 * that must be read by its children.
					 *
					 * `timeContainer` is not forwarded for elements that don't
					 * support it (e.g. animate, set) to avoid creating unintended
					 * seq/par containers.
					 *
					 * Inline animations use this to directly create their
					 * timing context related to the parent.
					 */
					if (destinationMatch.matchesAttribute("begin")) {
						contextsList.push(
							createTimeContext(token.content, {
								begin: token.attributes["begin"],
								end: token.attributes["end"],
								dur: token.attributes["dur"],
								timeContainer: destinationMatch.matchesAttribute("timeContainer")
									? token.attributes["timeContainer"]
									: undefined,
							}),
						);
					}

					/**
					 * Checking this allows us to also
					 * prevent adding new things to a new scope.
					 * Regions and stylings > style are meant to
					 * be set on the global scope.
					 */

					if (!isContentModuleElement(token.content)) {
						let attributes = NodeAttributes.NO_ATTRS;

						if (contextsList.length) {
							treeScope = createScope(treeScope, ...contextsList);
						} else {
							attributes = NodeAttributes.NO_SCOPE_CREATION;
						}

						nodeTree.push(
							createNodeWithAttributes(
								createNodeWithScope(
									createNodeWithDestinationMatch(token, destinationMatch),
									treeScope,
								),
								attributes,
							),
						);

						continue;
					}

					if (destinationMatch.matchesAttribute("region") && token.attributes["region"]) {
						const regionContext = readScopeRegionContext(treeScope);
						const flowedRegion = regionContext?.getRegionById(token.attributes["region"]);

						if (flowedRegion) {
							contextsList.push(
								createTemporalActiveContext({
									regionIDRef: token.attributes["region"],
								}),
							);
						}
					}

					if (destinationMatch.matchesAttribute("tts:*")) {
						const inlineStyles = extractInlineStylesFromToken(token);

						if (inlineStyles) {
							contextsList.push(
								createStyleContainerContext([inlineStyles]),
								createTemporalActiveContext({
									stylesIDRefs: [inlineStyles["xml:id"]],
								}),
							);
						}
					}

					if (token.attributes["style"] && destinationMatch.matchesAttribute("style")) {
						const outOfLineStyles = getOutOfLineStylesByIDREFS(token, treeScope, onErrorReport);

						if (outOfLineStyles.length) {
							contextsList.push(
								createTemporalActiveContext({
									stylesIDRefs: outOfLineStyles.map(({ "xml:id": id }) => id),
								}),
							);
						}
					}

					treeScope = createScope(treeScope, ...contextsList);

					nodeTree.push(
						createNodeWithAttributes(
							createNodeWithScope(
								createNodeWithDestinationMatch(token, destinationMatch),
								treeScope,
							),
							NodeAttributes.NO_ATTRS,
						),
					);

					/**
					 * Computing out-of-line animations referenceBegin requires the
					 * element to be already in the node tree. TimeContext `startTime`
					 * and `endTime` are computed when the scope is attached.
					 */
					if (token.attributes["animate"] && destinationMatch.matchesAttribute("animate")) {
						const animationsFactories = getOutOfLineAnimationsFactoriesByIDREFS(
							token,
							treeScope,
							onErrorReport,
						);

						if (animationsFactories.length) {
							for (const factory of animationsFactories) {
								const scope = createScope(
									treeScope,
									createTimeContext(factory.sourceElement, {
										begin: factory.tokenAttributes["begin"],
										end: factory.tokenAttributes["end"],
										dur: factory.tokenAttributes["dur"],
									}),
								);

								const animation = factory.createInstance(scope, token.content);

								/**
								 * For referenceBegin for multiple out-of-line animations applied to the same element
								 * to be computed correctly, we need each animation to be added right after animation
								 * scope is created.
								 */
								treeScope.addContexts(
									createAnimationContainerContext([animation]),
									createTemporalActiveContext({
										animationsIDRefs: [animation.id],
									}),
								);
							}
						}
					}

					break;
				}

				case TokenType.END_TAG: {
					if (!nodeTree.currentNode) {
						continue;
					}

					if (nodeTree.currentNode.content.content !== token.content) {
						continue;
					}

					if (isNodeMatched(nodeTree.currentNode.content)) {
						// Pruned by rules, not by destination mismatching

						const currentNode = nodeTree.currentNode.content;

						if (isNodeOwningScope(currentNode)) {
							treeScope = currentNode[nodeScopeSymbol].parent;
						}
					}

					if (isNodeIgnored(nodeTree.currentNode.content)) {
						nodeTree.pop();
						break;
					}

					if (token.content === "tt") {
						nodeTree.pop();
						break;
					}

					if (isInlineAnimation(nodeTree.currentNode)) {
						const animationFactory = getInlineAnimationFactoryFromOpeningTag(
							nodeTree.currentNode,
							onErrorReport,
						);

						if (animationFactory) {
							/**
							 * Inline animation already create a scope for the token
							 * that has, as parent, the element containing them. So
							 * timing is already aligned.
							 */
							const animation = animationFactory.createInstance(
								nodeTree.currentNode.content[nodeScopeSymbol],
								nodeTree.currentNode.parent!.content.content,
							);

							treeScope!.addContexts(
								createAnimationContainerContext([animation]),
								createTemporalActiveContext({
									animationsIDRefs: [animation.id],
								}),
							);
						}

						nodeTree.pop();
						break;
					}

					/**
					 * Processing inline regions to be saved.
					 * Remember: inline regions end before we
					 * can process a cue (paragraph) content
					 */

					if (isInlineRegion(nodeTree.currentNode)) {
						const inlineRegion = getInlineRegionFromOpeningTag(nodeTree.currentNode);

						treeScope = createScope(
							treeScope,
							createRegionContainerContext([inlineRegion]),
							createTemporalActiveContext({
								regionIDRef: inlineRegion.attributes["xml:id"]!,
							}),
						);

						nodeTree.pop();
						break;
					}

					/**
					 * Processing [out-of-line region]
					 * @see https://w3c.github.io/ttml2/#terms-out-of-line-region
					 */

					const closingElement = nodeTree.pop()!;

					for (let i = 0; i < closingElement.children.length; i++) {
						const child = closingElement.children[i]!;

						if (isNodeIgnored(child.content) || isNodeConsumed(child.content)) {
							closingElement.children.splice(i, 1);
							i--;
						}
					}

					if (closingElement.content.content === "span" && !closingElement.children.length) {
						appendNodeAttributes(closingElement.content, NodeAttributes.IGNORED);
						break;
					}

					if (isLayoutElement(closingElement)) {
						const outOfLineRegions = extractOutOfLineRegions(closingElement);

						if (outOfLineRegions.length) {
							rootScope.addContexts(createRegionContainerContext(outOfLineRegions));
						}

						break;
					}

					if (isStylingElement(closingElement)) {
						const initialStyles = extractInitialStyles(closingElement);
						const outOfLineStyles = initialStyles.concat(
							extractOutOfLineStyles(closingElement, rootScope),
						);

						rootScope.addContexts(
							createStyleContainerContext(outOfLineStyles),
							createTemporalActiveContext({
								stylesIDRefs: outOfLineStyles.map(({ "xml:id": id }) => id),
							}),
						);

						break;
					}

					if (isAnimationElement(closingElement)) {
						const animationsFactories = extractOutOfLineAnimations(closingElement, rootScope);

						rootScope.addContexts(
							//
							createAnimationContainerContext(animationsFactories),
						);

						break;
					}

					if (shouldProduceCueForToken(closingElement)) {
						const nodeForParsing = Object.create(closingElement, {
							children: {
								value: closingElement.children.filter(
									(child) => !isNodeIgnored(child.content) && !isNodeConsumed(child.content),
								),
								enumerable: true,
							},
						});

						if (!nodeForParsing.children.length) {
							break;
						}

						appendNodeAttributes(closingElement.content, NodeAttributes.CONSUMED);

						const nextCues = parseCue(nodeForParsing);
						cues = cues.concat(nextCues);

						yield nextCues;
					}

					break;
				}
			}
		}

		if (!readScopeDocumentContext(rootScope)) {
			yield [
				{
					error: new Error("Document failed to parse: <tt> element is apparently missing."),
					isCritical: true,
					failedChunk: rawContent,
				},
			];
		} else if (!cues.length) {
			yield [
				{
					error: new Error("Document parsed successfully but no cues have been found."),
					isCritical: false,
					failedChunk: rawContent,
				},
			];
		}
	}
}

// ******************************************** //
// *** REGIONS EXTRACTION AND PREPROCESSING *** //
// ******************************************** //
// region region extraction

/**
 * Having two nested elements that flow into different regions is forbidden.
 * The same is valid if a parent flows inside a out-of-line region
 * while a child flows inside a different (inline) region.
 *
 * @example
 * |--------------------------------|----------------------------------------------------|
 * | Before [process inline region]	|	 After [process inline region]										 |
 * | 																|	 (inline region gets moved)												 |
 * |--------------------------------|----------------------------------------------------|
 * | <tt>														| <tt>																							 |
 * | 	<head>												| 	<head>																					 |
 * | 		<region xml:id="r1" />			| 		<region xml:id="r1" />												 |
 * | 																| 		<region xml:id="__custom_id__" />		<----			 |
 * | 	</head>												| 	</head>																		|			 |
 * | 	<body region="r1">						| 	<body region="r1">										 		|			 |
 * | 		<div>												| 		<div region="__custom_id__">						|			 |
 * | 			<region ... />						| 																				>----			 |
 * | 			<p>...</p>								| 			<p>...</p>																	 |
 * | 		</div>											| 		</div>																				 |
 * | 	</body>												| 	</body>																					 |
 * | </tt>													| </tt>																							 |
 * |________________________________|____________________________________________________|
 *
 * Therefore, for the [associate region] procedure, the whole
 * div will end up being pruned, because of a different region.
 *
 * @see https://w3c.github.io/ttml2/#procedure-process-inline-regions
 */
function isInlineRegionConflicting(scope: Scope): boolean {
	const temporalActiveContext = readScopeTemporalActiveContext(scope);

	if (!temporalActiveContext) {
		return false;
	}

	return Boolean(temporalActiveContext.region?.id);
}

/**
 * Default region is active when no out-of-line region is defined in the document.
 * TTML specifies that:
 *
 * > Furthermore, if no out-of-line region is specified,
 * > then the region attribute must not be specified on
 * > any content element in the document instance.
 *
 * @TODO this is marked as a must, so should we throw an error?
 */
function isDefaultRegionActive(scope: Scope): boolean {
	const regionContext = readScopeRegionContext(scope);

	if (!regionContext) {
		return true;
	}

	return !regionContext.regions.length;
}

/**
 * By TTML specification, "flowing into a region" means that an element gets
 * associated with that specific region.
 *
 * Flowing into a region is allowed only if the Default Region is active (not the
 * case here), if an element doesn't have a region associated yet (which is required if the
 * default region is not active) or if the region associated is the same as the parent one.
 *
 * In the example below, out-of-line regions definitions are omitted.
 *
 * @example
 * ```xml
 * <div region="r1">
 * 	<!-- paragraph element will get pruned by the ISD associated with Region `r1` -->
 * 	<!-- Same would be valid with a different region on a span inside the `p` -->
 * 	<p region="r2">...</p>
 * </div>
 * <!--
 * 	This div will get pruned as well, as the previous sibling
 * 	has a region, but default region is not active.
 * -->
 * <div>
 *     <!-- ... -->
 * </div>
 * ```
 */
function flowingIntoRegionConflicts(targetRegionId: string, scope: Scope): boolean {
	const temporalActiveContext = readScopeTemporalActiveContext(scope);

	if (!temporalActiveContext?.region) {
		return false;
	}

	return temporalActiveContext.region.id !== targetRegionId;
}

function isInlineRegion(currentNode: NodeWithRelationship<Token>): boolean {
	if (!isRegionElement(currentNode)) {
		return false;
	}

	const parentNode = currentNode.parent!.content.content;

	return isBlockClassElement(parentNode);
}

/**
 * From "[process inline regions]" procedure:
 *
 * > If the `[attributes]` information item property of R' does not include
 * > an `xml:id` attribute, then add an implied `xml:id` attribute with a
 * > generated value _ID_ that is unique within the scope of the TTML
 * > document instance;
 * >
 * > otherwise, let _ID_ be the value of the `xml:id` attribute of R'
 *
 * ---
 *
 * This function is called when we receive the closing tag of an inline region.
 * This means that we have all the information about the region itself in the
 * opening tag.
 */
function getInlineRegionFromOpeningTag(
	openingTag: NodeWithRelationship<Token & NodeWithScope>,
): RegionContainerContextState {
	const {
		content: { attributes: regionAttributes },
		parent,
		children,
	} = openingTag;

	const {
		content: { attributes: parentAttributes },
	} = parent!;

	const regionIdBody =
		regionAttributes["xml:id"] ||
		(parentAttributes["xml:id"] && `in:region-${parentAttributes["xml:id"]}`) ||
		generateSyntheticId("in:region");

	return {
		attributes: Object.create(regionAttributes, {
			"xml:id": {
				value: regionIdBody,
			},
		}),
		children,
	};
}

function isRegionElement(currentNode: NodeWithRelationship<Token>): boolean {
	return currentNode.content.content === "region";
}

function isLayoutElement(currentNode: NodeWithRelationship<Token>): boolean {
	return currentNode.content.content === "layout";
}

function extractOutOfLineRegions(
	currentNode: NodeWithRelationship<Token & NodeWithScope>,
): RegionContainerContextState[] {
	const { children } = currentNode;

	if (!children.length) {
		return [];
	}

	const regions: RegionContainerContextState[] = [];

	for (const child of children) {
		if (!isRegionElement(child)) {
			continue;
		}

		const { content: tokenContent, children: regionChildren } = child;

		regions.push({ attributes: tokenContent.attributes, children: regionChildren });
	}

	return regions;
}

// ******************************************* //
// *** STYLES EXTRACTION AND PREPROCESSING *** //
// ******************************************* //
// region styles extraction

function isStylingElement(currentNode: NodeWithRelationship<Token>): boolean {
	return currentNode.content.content === "styling";
}

function extractInitialStyles(
	currentNode: NodeWithRelationship<Token>,
): StyleContainerContextState[] {
	const { children } = currentNode;

	if (!children.length) {
		return [];
	}

	const styles: StyleContainerContextState[] = [];

	for (const { content } of children) {
		if (content.content !== "initial") {
			continue;
		}

		styles.push(
			Object.create(content.attributes, {
				"xml:id": {
					value: content.attributes["xml:id"] || generateSyntheticId("in:style"),
					enumerable: true,
				},
				kind: {
					value: "initial",
				},
			}),
		);
	}

	return styles;
}

/**
 * Prepares style nodes to be fed into the Style context, which
 * will filter the attributes.
 *
 * @param currentNode
 * @returns
 */
function extractOutOfLineStyles(
	currentNode: NodeWithRelationship<Token>,
	scope: Scope,
): StyleContainerContextState[] {
	const { children } = currentNode;

	const styles: StyleContainerContextState[] = [];

	for (const { content } of children) {
		if (content.content !== "style") {
			continue;
		}

		if (!isUniquelyAnnotatedNode(content.attributes)) {
			const errorContext = readScopeErrorContext(scope)!;

			errorContext.report(
				new Error(
					`Style element '${content.content}' has no 'xml:id' attribute. Although it not mandatory, this style won't be able to be referenced by any element.`,
				),
				false,
			);
		}

		styles.push(
			Object.create(content.attributes, {
				kind: {
					value: "referential",
					enumerable: true,
				},
			}),
		);
	}

	return styles;
}

/**
 * Perpares all the inline styles to be added to the Style context,
 * which will filter the attributes.
 *
 * @param token
 * @returns
 */
function extractInlineStylesFromToken(
	token: Token,
): (Record<string, string> & UniquelyAnnotatedNode & { kind: "inline" }) | undefined {
	const { attributes } = token;
	const inlineStyles: Record<string, string> = extractStyleAttributes(attributes);

	if (!Object.keys(inlineStyles).length) {
		return undefined;
	}

	return Object.create(inlineStyles, {
		"xml:id": {
			value: attributes["xml:id"] || generateSyntheticId("in:style"),
			enumerable: true,
		},
		kind: {
			value: "inline",
		},
	});
}

function getOutOfLineStylesByIDREFS(
	token: Token,
	scope: Scope,
	onStyleNotFound: (error: Error) => void,
): TTMLStyle[] {
	const { attributes } = token;
	const styleContext = readScopeStyleContainerContext(scope);

	if (!styleContext) {
		onStyleNotFound(
			new Error(
				`Element '${token.content}' (id: ${attributes["xml:id"] || "(n/a)"}) referenced style(s) '${attributes["style"]}', but no out-of-line styles were defined in this document. Ignored.`,
			),
		);

		return [];
	}

	const idrefsStyleList = attributes["style"]!.split(/\s+/);
	const referentialStyles: TTMLStyle[] = [];

	for (const idref of idrefsStyleList) {
		const style = styleContext.getStyleByIDRef(idref);

		if (!style) {
			onStyleNotFound(
				new Error(
					`Element '${token.content}' (id: ${attributes["xml:id"] || "(n/a)"}) referenced style '${idref}', but no such out-of-line style was defined in this document. Ignored.`,
				),
			);

			continue;
		}

		referentialStyles.push(style);
	}

	return referentialStyles;
}

// ********************************************** //
// *** ANIMATION EXTRACTION AND PREPROCESSING *** //
// ********************************************** //
// region animation extraction

type AnimateOrSetToken = NodeWithRelationship<
	Token & NodeWithScope & { content: "animate" | "set" }
>;

export function isAnimateOrSetElement<T extends NodeWithRelationship<Token>>(
	currentNode: T,
): currentNode is T & AnimateOrSetToken {
	return currentNode.content.content === "animate" || currentNode.content.content === "set";
}

function isInlineAnimation(
	currentNode: NodeWithRelationship<Token & NodeWithDestinationMatch>,
): currentNode is typeof currentNode & AnimateOrSetToken {
	const parentNode = currentNode.parent!.content;

	if (isLayoutClassElement(parentNode.content)) {
		/**
		 * Inline animations within regions are applied through the region context
		 * itself.
		 */
		return false;
	}

	const isParentAllowedToContainInlineAnimation =
		parentNode[nodeMatchSymbol]?.matchesAttribute("animate") || false;

	return isParentAllowedToContainInlineAnimation && isAnimateOrSetElement(currentNode);
}

function isAnimationElement(currentNode: NodeWithRelationship<Token>): boolean {
	return currentNode.content.content === "animation";
}

function extractOutOfLineAnimations(
	currentNode: NodeWithRelationship<Token & NodeWithScope>,
	scope: Scope,
): AnimationFactory[] {
	const { children } = currentNode;

	if (!children.length) {
		return [];
	}

	const errorContext = readScopeErrorContext(scope)!;
	const animations: AnimationFactory[] = [];

	for (const node of children) {
		if (!isAnimateOrSetElement(node)) {
			continue;
		}

		const tokenContent = node.content;

		if (!isUniquelyAnnotatedNode(tokenContent.attributes)) {
			errorContext.report(
				new Error(
					`Animation element '${tokenContent.content}' has no 'xml:id' attribute. Ignored.`,
				),
				false,
			);

			continue;
		}

		const animationId = tokenContent.attributes["xml:id"];

		const animationFactory = getAnimationFactoryFromToken(node, animationId, (error) =>
			errorContext.report(error, false),
		);

		if (animationFactory) {
			animations.push(animationFactory);
		}
	}

	return animations;
}

function getInlineAnimationFactoryFromOpeningTag(
	openingTag: NodeWithRelationship<Token & NodeWithDestinationMatch> & AnimateOrSetToken,
	onInvalidAnimation: (error: Error) => void,
): AnimationFactory | undefined {
	const { content, parent } = openingTag;

	const animationId = getInlineAnimationId(content, parent?.content);

	return getAnimationFactoryFromToken(openingTag, animationId, onInvalidAnimation);
}

function getAnimationFactoryFromToken(
	token: AnimateOrSetToken,
	animationId: string,
	onInvalidAnimation: (error: Error) => void,
): AnimationFactory | undefined {
	const tokenAttributes = token.content.attributes;

	return createAnimationFactory(
		animationId,
		token.content.content,
		tokenAttributes,
		onInvalidAnimation,
	);
}

function getInlineAnimationId(token: Token, parent?: Token): string {
	if (token.attributes["xml:id"]) {
		/*
		 * Always prefix with "in:animation-" even when the element has its own xml:id.
		 * ":" is not valid in XML NCNames, so this ID cannot be authored in TTML
		 * and cannot accidentally collide with out-of-line animation IDs.
		 */
		return `in:animation-${token.attributes["xml:id"]}`;
	}

	if (parent?.attributes["xml:id"]) {
		return `in:animation-${parent.attributes["xml:id"]}`;
	}

	return generateSyntheticId("in:animation");
}

/**
 * Given a token having an "animate" attribute, look for the corresponding animation
 * definitions and hence validates the animations themselves. Then, returns the list
 * of valid animation IDs to be added to the temporal active context.
 *
 * @param token
 * @param scope
 * @returns
 */
function getOutOfLineAnimationsFactoriesByIDREFS(
	token: Token,
	scope: Scope,
	onAnimationNotFound: (error: Error) => void,
): AnimationFactory[] {
	const { attributes } = token;
	const animationContext = readScopeAnimationContext(scope);

	if (!animationContext) {
		onAnimationNotFound(
			new Error(
				`Element '${token.content}' (id: ${attributes["xml:id"] || "(n/a)"}) referenced animation(s) '${attributes["animate"]}', but no out-of-line animations were defined in this document. Ignored.`,
			),
		);

		return [];
	}

	const idrefsAnimationList = attributes["animate"]!.split(/\s+/);
	const seenAnimationIDRefs = new Set<string>();
	const animationFactories: AnimationFactory[] = [];

	for (const idref of idrefsAnimationList) {
		const animationFactory = animationContext.getAnimationById(idref);

		if (!animationFactory || animationFactory.type !== "factory") {
			onAnimationNotFound(
				new Error(
					`Element '${token.content}' (id: ${attributes["xml:id"] || "(n/a)"}) referenced animation '${idref}', but no such out-of-line animation was defined in this document. Ignored.`,
				),
			);

			continue;
		}

		/**
		 * @see §13.2.1
		 * > A given IDREF must not appear more than one time in the value of an animate attribute.
		 */
		if (seenAnimationIDRefs.has(idref)) {
			onAnimationNotFound(
				new Error(
					`Element '${token.content}' (id: ${attributes["xml:id"] || "(n/a)"}) referenced animation '${idref}' multiple times. Duplicated references are not allowed.`,
				),
			);

			continue;
		}

		seenAnimationIDRefs.add(idref);
		animationFactories.push(animationFactory);
	}

	return animationFactories;
}
/**
 * When either a paragraph or a span flowing into a valid region
 * are closing, they may be eligibe for producing a cue.
 *
 * A span with a valid region may have as sibling another span
 * sibling flowing into a different region. This is according to
 * the ISD (Intermediate Synchronic Document) construction step
 * [construct intermediate document] and [associate region].
 *
 * @param token
 * @returns
 */
function shouldProduceCueForToken(token: NodeWithRelationship<Token & NodeWithScope>) {
	const { [nodeScopeSymbol]: scope, attributes, content } = token.content;

	const isParagraphClosing = content === "p";

	if (isDefaultRegionActive(scope) && isParagraphClosing) {
		return true;
	}

	const closingElementRegion = attributes["region"];

	const temporalActiveContext = readScopeTemporalActiveContext(scope);

	const isElementOwnedRegionActive =
		temporalActiveContext?.region && temporalActiveContext?.region?.id === closingElementRegion;

	/**
	 * An element repeating parent's region shouldn't produce cues on its
	 * own because parent will already produce one or more on its own.
	 */
	const isSameRegionInherited = Boolean(
		scope.parent && readScopeTemporalActiveContext(scope.parent)?.region,
	);

	return (isElementOwnedRegionActive && !isSameRegionInherited) || isParagraphClosing;
}
