import { describe, it, expect, jest } from "@jest/globals";
import { createScope, onMergeSymbol } from "../../lib/Parser/Scope/Scope.js";
import { createTimeContext, readScopeTimeContext } from "../../lib/Parser/Scope/TimeContext.js";
import {
	createStyleContainerContext,
	readScopeStyleContainerContext,
} from "../../lib/Parser/Scope/StyleContainerContext.js";
import {
	createRegionContainerContext,
	readScopeRegionContext,
} from "../../lib/Parser/Scope/RegionContainerContext.js";
import {
	createDocumentContext,
	readScopeDocumentContext,
} from "../../lib/Parser/Scope/DocumentContext.js";
import {
	createAnimationContainerContext,
	createAnimationFactory,
} from "../../lib/Parser/Scope/AnimationContainerContext.js";
import { createTemporalActiveContext } from "../../lib/Parser/Scope/TemporalActiveContext.js";
import { NodeTree } from "../../lib/Parser/Tags/NodeTree.js";
import { nodeScopeSymbol } from "../../lib/Parser/Tags/NodeAttributes.js";
import { TokenType } from "../../lib/Parser/Token.js";

/**
 * @typedef {import("../../lib/Parser/Scope/Scope.js").Context<ContentType>} Context<ContentType>
 * @template {string[]} ContentType
 */

/**
 * @typedef {Context<ContentType> & { content: ContentType; exposed_mockedSymbol?: symbol }} MockedContextExtension<ContentType>
 * @template {string[]} ContentType
 */

/**
 * @callback mockedContext
 * @param {Array<string>} [contents]
 * @returns {MockedContextExtension | null}
 */

describe("Scope and contexts", () => {
	describe("Scope", () => {
		it("should accept several contexts as input", () => {
			const mockedContext = () => {
				const mockedContextSymbol = Symbol("mockedContextSymbol");

				const contextFactory = (_scope) => {
					// @ts-ignore
					contextFactory.exposedContext = {
						identifier: mockedContextSymbol,
						get content() {
							return [];
						},
						get exposed_mockedSymbol() {
							return mockedContextSymbol;
						},
					};

					// @ts-ignore
					return contextFactory.exposedContext;
				};

				contextFactory.exposedSymbol = mockedContextSymbol;

				return contextFactory;
			};

			const contexts = [mockedContext(), mockedContext(), mockedContext(), mockedContext()];
			const scope = createScope(undefined, ...contexts);

			expect(scope.getAllContexts().length).toBe(4);
			expect(scope.getContextByIdentifier(contexts[0].exposedSymbol)).toEqual(
				// @ts-ignore
				contexts[0].exposedContext,
			);
			expect(scope.getContextByIdentifier(contexts[1].exposedSymbol)).toEqual(
				// @ts-ignore
				contexts[1].exposedContext,
			);
			expect(scope.getContextByIdentifier(contexts[2].exposedSymbol)).toEqual(
				// @ts-ignore
				contexts[2].exposedContext,
			);
			expect(scope.getContextByIdentifier(contexts[3].exposedSymbol)).toEqual(
				// @ts-ignore
				contexts[3].exposedContext,
			);
		});

		it("should merge two contexts with the same identifier", () => {
			const mockedContextSymbol = Symbol("mockedContextSymbol");
			const mockedContext = (contents) => {
				return (_scope) => {
					return {
						identifier: mockedContextSymbol,
						get content() {
							return contents;
						},
						get args() {
							return [];
						},

						/**
						 *
						 * @param {MockedContextExtension<string[]>} incomingContext
						 */

						[onMergeSymbol](incomingContext) {
							contents.push(...incomingContext.content);
						},
					};
				};
			};

			const contexts = [mockedContext(["a", "b", "c", "d"]), mockedContext(["e", "f", "g", "h"])];
			const scope = createScope(undefined, contexts[0]);

			scope.addContexts(contexts[1]);

			expect(scope.getAllContexts().length).toBe(1);
			expect(
				// @ts-ignore
				scope.getContextByIdentifier(mockedContextSymbol).content,
			).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
		});

		it("should merge two contexts with the same identifier when a parent is available", () => {
			const mockedContextSymbol = Symbol("mockedContextSymbol");
			const mockedContext = (contents) => {
				return (_scope) => {
					return {
						ownContents: contents,
						parent: undefined,
						identifier: mockedContextSymbol,
						get content() {
							return contents;
						},
						get args() {
							return [];
						},

						/**
						 *
						 * @param {MockedContextExtension<string[]>} incomingContext
						 */

						[onMergeSymbol](incomingContext) {
							// @ts-ignore
							contents.push(...incomingContext.content);
						},
					};
				};
			};

			const contexts = [
				mockedContext(["a", "b", "c", "d"]),
				mockedContext(["e", "f", "g", "h"]),
				mockedContext(["j", "k", "l", "m"]),
			];
			const scope = createScope(undefined, contexts[0]);
			const scope2 = createScope(scope, contexts[1], contexts[2]);

			expect(scope2.getAllContexts().length).toBe(1);
			expect(
				// @ts-ignore
				scope2.getContextByIdentifier(mockedContextSymbol).content,
			).toEqual(["e", "f", "g", "h", "j", "k", "l", "m"]);
		});

		it("should not merge added contexts into the ones inherited from the parent", () => {
			const mockedContextSymbol = Symbol("mockedContextSymbol");
			const mockedContext = (contents) => {
				return (_scope) => {
					return {
						parent: undefined,
						identifier: mockedContextSymbol,
						get content() {
							return contents;
						},
						get args() {
							return [];
						},

						/**
						 *
						 * @param {MockedContextExtension<string[]>} incomingContext
						 */

						[onMergeSymbol](incomingContext) {
							// @ts-ignore
							contents.push(...incomingContext.content);
						},
					};
				};
			};

			const parentScope = createScope(undefined, mockedContext(["a", "b"]));
			const scope = createScope(parentScope);

			scope.addContexts(mockedContext(["c", "d"]));
			scope.addContexts(mockedContext(["e", "f"]));

			const parentContext = parentScope.getContextByIdentifier(mockedContextSymbol);
			const ownContext = scope.getContextByIdentifier(mockedContextSymbol);

			// @ts-ignore
			expect(parentContext.content).toEqual(["a", "b"]);
			// @ts-ignore
			expect(ownContext.content).toEqual(["c", "d", "e", "f"]);
			expect(ownContext.parent).toBe(parentContext);
		});
	});

	describe("TimeContext", () => {
		/**
		 * - On an element specifying both "dur" and "end", should win the
		 * 				Math.min(dur, end - begin). Test both cases.
		 */
		describe("endTime is the minimum of end and dur (same element)", () => {
			it("unit", () => {
				const scope = createScope(
					undefined,
					createDocumentContext(new NodeTree(), { "xml:lang": "" }),
					createTimeContext("span", {
						end: "10s",
						dur: "20s",
					}),
				);

				expect(readScopeTimeContext(scope).endTime).toBe(10000);
			});
		});

		describe("endTime is the minimum of end and dur (across scopes)", () => {
			it("unit", () => {
				const scope1 = createScope(
					undefined,
					createDocumentContext(new NodeTree(), { "xml:lang": "" }),
					createTimeContext("p", {
						end: "20s",
					}),
				);

				const scope2 = createScope(
					scope1,
					createTimeContext("span", {
						dur: "15s",
					}),
				);

				expect(readScopeTimeContext(scope2).endTime).toBe(15000);
			});
		});

		describe("endTime respects begin offset when comparing dur vs end", () => {
			it("unit", () => {
				const scope1 = createScope(
					undefined,
					createDocumentContext(new NodeTree(), { "xml:lang": "" }),
					createTimeContext("p", {
						begin: "5s",
						end: "20s",
					}),
				);

				const scope2 = createScope(
					scope1,
					createTimeContext("span", {
						dur: "16s",
					}),
				);

				expect(readScopeTimeContext(scope2).endTime).toBe(20000);
			});
		});

		describe("endTime is Infinity when neither dur nor end are specified in a par container", () => {
			it("unit", () => {
				const scope = createScope(
					undefined,
					createDocumentContext(new NodeTree(), { "xml:lang": "" }),
					createTimeContext("div", {
						timeContainer: "par",
					}),
				);

				expect(readScopeTimeContext(scope).endTime).toBe(Infinity);
			});
		});

		describe("endTime is 0 when neither dur nor end are specified in a seq container", () => {
			it("unit", () => {
				const nodeTree = new NodeTree();

				const seqContainerScope = createScope(
					undefined,
					createDocumentContext(nodeTree, { "xml:lang": "" }),
					createTimeContext("p", { timeContainer: "seq" }),
				);

				/*
				 * Simulate the adapter's nodeTree state just before a child element
				 * of the seq container would have its TimeContext attached: push a node
				 * that carries the seq container's scope (matching production behaviour)
				 * so currentNode is non-null with no children yet (= no prior siblings).
				 */
				nodeTree.push({ [nodeScopeSymbol]: seqContainerScope });

				const childScope = createScope(
					seqContainerScope,
					createTimeContext("span", { begin: "0s" }),
				);

				expect(readScopeTimeContext(childScope).endTime).toBe(0);
			});
		});

		describe("prior sibling timed element in a seq container (§I.2.2)", () => {
			/**
			 * Mirrors the adapter: a child's TimeContext is attached while its
			 * container is the current node, so the container's children are
			 * the prior siblings of the child.
			 */
			function createSeqContainer() {
				const nodeTree = new NodeTree();

				const scope = createScope(
					undefined,
					createDocumentContext(nodeTree, {
						"xml:lang": "",
					}),
					createTimeContext("p", {
						timeContainer: "seq",
					}),
				);

				nodeTree.push({
					[nodeScopeSymbol]: scope,
				});

				return {
					nodeTree,
					scope,
				};
			}

			/**
			 * Elements that don't accept a `begin` attribute (like `<br>`)
			 * get no TimeContext and share the scope of their container.
			 */
			function appendElement(container, element, timingAttributes) {
				const scope = timingAttributes
					? createScope(container.scope, createTimeContext(element, timingAttributes))
					: container.scope;

				container.nodeTree.track({
					type: TokenType.START_TAG,
					content: element,
					[nodeScopeSymbol]: scope,
				});
			}

			/**
			 * Text nodes are anonymous spans with a TimeContext of their own.
			 */
			function appendText(container, text) {
				const scope = createScope(
					container.scope,
					createTimeContext("span", {
						timeContainer: undefined,
					}),
				);

				container.nodeTree.track({
					type: TokenType.STRING,
					content: text,
					[nodeScopeSymbol]: scope,
				});
			}

			describe("a content element starts at the active end of the prior content sibling", () => {
				it("unit", () => {
					/*
					 * <p timeContainer="seq">
					 * 	<span dur="2s" />
					 * 	<span dur="1s" />   ← the element being timed
					 * </p>
					 */
					const container = createSeqContainer();

					appendElement(container, "span", {
						dur: "2s",
					});

					const scope = createScope(
						container.scope,
						createTimeContext("span", {
							dur: "1s",
						}),
					);

					const timeContext = readScopeTimeContext(scope);

					expect(timeContext.startTime).toBe(2000);
					expect(timeContext.endTime).toBe(3000);
				});
			});

			describe("a content element skips a prior <set> sibling", () => {
				it("unit", () => {
					/**
					 * This is the equivalent structure being created but the span is
					 * not being added to test that when the span is being added the
					 * computed begin time of the span is correct.
					 *
					 * <p timeContainer="seq">
					 * 	<set dur="1s" />
					 * 	<span dur="2s" />   ← the element being timed
					 * </p>
					 */
					const container = createSeqContainer();

					appendElement(container, "set", {
						dur: "1s",
					});

					const scope = createScope(
						container.scope,
						createTimeContext("span", {
							dur: "2s",
						}),
					);

					const timeContext = readScopeTimeContext(scope);

					expect(timeContext.startTime).toBe(0);
					expect(timeContext.endTime).toBe(2000);
				});
			});

			describe("a content element skips a prior <animate> sibling", () => {
				it("unit", () => {
					/*
					 * <p timeContainer="seq">
					 * 	<animate dur="1s" />
					 * 	<span dur="2s" />   ← the element being timed
					 * </p>
					 */
					const container = createSeqContainer();

					appendElement(container, "animate", {
						dur: "1s",
					});

					const scope = createScope(
						container.scope,
						createTimeContext("span", {
							dur: "2s",
						}),
					);

					const timeContext = readScopeTimeContext(scope);

					expect(timeContext.startTime).toBe(0);
					expect(timeContext.endTime).toBe(2000);
				});
			});

			describe("an animation starts at the active end of the prior animation sibling", () => {
				it("unit", () => {
					/*
					 * <p timeContainer="seq">
					 * 	<set dur="1s" tts:color="red" />
					 * 	<set dur="1s" />   ← the element being timed
					 * </p>
					 *
					 * Mirrors the adapter: when the second <set> is timed, the first
					 * one is already active on the <p>.
					 */
					const container = createSeqContainer();

					const previousAnimationScope = createScope(
						container.scope,
						createTimeContext("set", {
							dur: "1s",
						}),
					);

					const previousAnimationFactory = createAnimationFactory(
						"previous-animation",
						"set",
						{
							dur: "1s",
							"tts:color": "red",
						},
						(error) => {
							throw error;
						},
					);

					const previousAnimation = previousAnimationFactory.createInstance(
						previousAnimationScope,
						"p",
					);

					container.scope.addContexts(
						createAnimationContainerContext([previousAnimation]),
						createTemporalActiveContext({
							animationsIDRefs: [previousAnimation.id],
						}),
					);

					const scope = createScope(
						container.scope,
						createTimeContext("set", {
							dur: "1s",
						}),
					);

					const timeContext = readScopeTimeContext(scope);

					expect(timeContext.startTime).toBe(1000);
					expect(timeContext.endTime).toBe(2000);
				});
			});

			describe("a content element skips a prior <br> sibling", () => {
				it("unit", () => {
					/*
					 * <p timeContainer="seq">
					 * 	<span dur="2s" />
					 * 	<br />
					 * 	<span dur="1s" />   ← the element being timed
					 * </p>
					 */
					const container = createSeqContainer();

					appendElement(container, "span", {
						dur: "2s",
					});

					appendElement(container, "br");

					const scope = createScope(
						container.scope,
						createTimeContext("span", {
							dur: "1s",
						}),
					);

					const timeContext = readScopeTimeContext(scope);

					expect(timeContext.startTime).toBe(2000);
					expect(timeContext.endTime).toBe(3000);
				});
			});

			describe("a content element skips a prior anonymous span sibling", () => {
				it("unit", () => {
					/*
					 * <p timeContainer="seq">
					 * 	<span dur="2s" />
					 * 	Hello
					 * 	<span dur="1s" />   ← the element being timed
					 * </p>
					 */
					const container = createSeqContainer();

					appendElement(container, "span", {
						dur: "2s",
					});

					appendText(container, "Hello");

					const scope = createScope(
						container.scope,
						createTimeContext("span", {
							dur: "1s",
						}),
					);

					const timeContext = readScopeTimeContext(scope);

					expect(timeContext.startTime).toBe(2000);
					expect(timeContext.endTime).toBe(3000);
				});
			});
		});

		describe("time values with surrounding whitespace are parsed", () => {
			it("unit", () => {
				const scope = createScope(
					undefined,
					createDocumentContext(new NodeTree(), { "xml:lang": "" }),
					createTimeContext("p", {
						begin: " 1s ",
						end: " 00:00:02.000 ",
					}),
				);

				expect(readScopeTimeContext(scope).startTime).toBe(1000);
				expect(readScopeTimeContext(scope).endTime).toBe(2000);

				const durScope = createScope(
					undefined,
					createDocumentContext(new NodeTree(), { "xml:lang": "" }),
					createTimeContext("p", {
						begin: " 1s ",
						dur: " 3s ",
					}),
				);

				expect(readScopeTimeContext(durScope).endTime).toBe(4000);
			});
		});
	});

	describe("RegionContainerContext", () => {
		function makeRegion(id, extraAttrs = {}) {
			return { attributes: { "xml:id": id, ...extraAttrs }, children: [] };
		}

		it("should return undefined for an unknown idref", () => {
			const scope = createScope(undefined, createRegionContainerContext([makeRegion("r1")]));
			expect(readScopeRegionContext(scope).getRegionById("unknown")).toBeUndefined();
		});

		it("should return undefined when idref is not provided", () => {
			const scope = createScope(undefined, createRegionContainerContext([makeRegion("r1")]));
			expect(readScopeRegionContext(scope).getRegionById(undefined)).toBeUndefined();
		});

		it("should find a region by its id", () => {
			const scope = createScope(
				undefined,
				createRegionContainerContext([makeRegion("r1"), makeRegion("r2")]),
			);
			const region = readScopeRegionContext(scope).getRegionById("r1");
			expect(region).toBeDefined();
			expect(region.id).toBe("r1");
		});

		it("should expose all registered regions through .regions", () => {
			const scope = createScope(
				undefined,
				createRegionContainerContext([makeRegion("r1"), makeRegion("r2")]),
			);
			const ids = readScopeRegionContext(scope).regions.map((r) => r.id);
			expect(ids).toEqual(["r1", "r2"]);
		});

		it("should skip regions without an xml:id", () => {
			const scope = createScope(
				undefined,
				createRegionContainerContext([{ attributes: {}, children: [] }, makeRegion("r1")]),
			);
			expect(readScopeRegionContext(scope).regions.length).toBe(1);
			expect(readScopeRegionContext(scope).regions[0].id).toBe("r1");
		});

		it("should return null when contextState is empty", () => {
			const scope = createScope(undefined, createRegionContainerContext([]));
			expect(readScopeRegionContext(scope)).toBeUndefined();
		});

		it("should accumulate regions from a merged context", () => {
			const scope = createScope(undefined, createRegionContainerContext([makeRegion("r1")]));
			scope.addContexts(createRegionContainerContext([makeRegion("r2")]));
			const ids = readScopeRegionContext(scope).regions.map((r) => r.id);
			expect(ids).toContain("r1");
			expect(ids).toContain("r2");
		});

		it("should find a region from a parent scope", () => {
			const parent = createScope(undefined, createRegionContainerContext([makeRegion("r1")]));
			const child = createScope(parent, createRegionContainerContext([makeRegion("r2")]));
			expect(readScopeRegionContext(child).getRegionById("r1")).toBeDefined();
			expect(readScopeRegionContext(child).getRegionById("r2")).toBeDefined();
		});
	});

	describe("StyleContext", () => {
		it("should merge multiple style contexts on the same scope", () => {
			const scope = createScope(
				undefined,
				createStyleContainerContext([
					{
						"xml:id": "t1",
						"tts:textColor": "blue",
						"tts:backgroundColor": "rose",
						kind: "inline",
					},
				]),
				createStyleContainerContext([
					{
						"xml:id": "t2",
						"tts:textColor": "blue",
						kind: "inline",
					},
				]),
			);

			expect(readScopeStyleContainerContext(scope).getStyleByIDRef("t1")).toMatchObject({
				"xml:id": "t1",
				styleAttributes: {
					"tts:textColor": "blue",
					"tts:backgroundColor": "rose",
				},
			});

			expect(readScopeStyleContainerContext(scope).getStyleByIDRef("t2")).toMatchObject({
				"xml:id": "t2",
				styleAttributes: {
					"tts:textColor": "blue",
				},
			});
		});
	});

	describe("DocumentContext", () => {
		describe("ttp:cellResolution", () => {
			it("should default to [32, 15] when not specified", () => {
				const scope = createScope(
					undefined,
					createDocumentContext(new NodeTree(), { "xml:lang": "" }),
				);
				expect(readScopeDocumentContext(scope).attributes["ttp:cellResolution"]).toEqual([32, 15]);
			});

			it("should default to [32, 15] when columns or rows are below 1", () => {
				const scope = createScope(
					undefined,
					createDocumentContext(new NodeTree(), {
						"xml:lang": "",
						"ttp:cellResolution": "0 -5",
					}),
				);
				expect(readScopeDocumentContext(scope).attributes["ttp:cellResolution"]).toEqual([32, 15]);
			});

			it("should use the provided values when valid", () => {
				const scope = createScope(
					undefined,
					createDocumentContext(new NodeTree(), {
						"xml:lang": "",
						"ttp:cellResolution": "40 20",
					}),
				);
				expect(readScopeDocumentContext(scope).attributes["ttp:cellResolution"]).toEqual([40, 20]);
			});
		});

		describe("ttp:frameRate", () => {
			/**
			 * TTML2 §7.2.5: "If not specified, the frame rate must be considered [...]
			 * if no application defined frame rate applies, then thirty (30) frames per second."
			 */
			it("should default to 30 when not specified", () => {
				const scope = createScope(
					undefined,
					createDocumentContext(new NodeTree(), { "xml:lang": "" }),
				);
				expect(readScopeDocumentContext(scope).attributes["ttp:frameRate"]).toBe(30);
			});

			it("should default to 30 when not greater than 0", () => {
				const scope = createScope(
					undefined,
					createDocumentContext(new NodeTree(), {
						"xml:lang": "",
						"ttp:frameRate": "0",
					}),
				);
				expect(readScopeDocumentContext(scope).attributes["ttp:frameRate"]).toBe(30);
			});

			it("should use the provided value when valid", () => {
				const scope = createScope(
					undefined,
					createDocumentContext(new NodeTree(), {
						"xml:lang": "",
						"ttp:frameRate": "25",
					}),
				);
				expect(readScopeDocumentContext(scope).attributes["ttp:frameRate"]).toBe(25);
			});
		});

		describe("ttp:tickRate", () => {
			/**
			 * TTML2 §7.2.10: "If not specified, then if a frame rate is specified, the tick rate
			 * must be considered to be the effective frame rate multiplied by the sub-frame rate
			 * [...]; or, if no frame rate is specified, the tick rate must be considered to be one (1)"
			 */
			it("should default to 1 when neither ttp:tickRate nor ttp:frameRate are specified", () => {
				const scope = createScope(
					undefined,
					createDocumentContext(new NodeTree(), { "xml:lang": "" }),
				);
				expect(readScopeDocumentContext(scope).attributes["ttp:tickRate"]).toBe(1);
			});

			it("should default to ttp:frameRate multiplied by ttp:subFrameRate when only frame rates are specified", () => {
				const scope = createScope(
					undefined,
					createDocumentContext(new NodeTree(), {
						"xml:lang": "",
						"ttp:frameRate": "25",
						"ttp:subFrameRate": "2",
					}),
				);
				expect(readScopeDocumentContext(scope).attributes["ttp:tickRate"]).toBe(50);
			});
		});
	});
});
