import type { CueNode, Region, RenderingModifiers } from "@sub37/adapter-utils";
import { Entities } from "@sub37/adapter-utils";
import { CSSVAR_TEXT_COLOR } from "./constants";
import { buildKeyframesCSS, buildAnimationShorthand } from "./animationCSS.js";
import type { Sub37Region } from "./RegionElement.js";
import "./RegionElement.js";

export interface OrchestratorSettings {
	/**
	 * The maximum amount of lines on which the cue should be rendered on.
	 * Gets overridden by track's region lines property (if available).
	 * Defaults to `2`.
	 */
	lines: number;

	/**
	 * Allows enabling a Youtube-like mode, for which the first line
	 * is shifted down when nothing else if available.
	 *
	 * This is not available when a region defines an height.
	 *
	 * Defaults to `false`.
	 */
	shiftDownFirstLine?: boolean;

	/**
	 * When a track region's height might cut a line, this
	 * allows renderer to paint the full line in its height
	 * instead of cut.
	 *
	 * Defaults to `false`.
	 * @deprecated Use `snapHeightToLineGrid` instead.
	 */
	roundRegionHeightLineFit?: boolean;

	/**
	 * After rendering, snaps the region height to the nearest whole
	 * multiple of the actual line height (measured in px from the DOM).
	 * Prevents partially-visible lines regardless of what unit the
	 * authored region height uses (`%`, `px`, `em`, etc.).
	 *
	 * Defaults to `true`.
	 */
	snapHeightToLineGrid?: boolean;
}

/**
 * This is the minimum frequency time of the
 * server. If a lower frequency is specified
 * in the server and some timed cues are distant
 * less than 250ms each other, some bad ui effects
 * might happen.
 */

const LINES_TRANSITION_TIME_MS = 250;
const ROOT_TAG_NAME = "sub37-region";
const DEFAULT_LINE_HEIGHT_EM = 1.5;

const UNIT_REGEX = /\d+(?:\.\d+)?[a-zA-Z%]+$/;

export default class TreeOrchestrator {
	private static DEFAULT_SETTINGS: OrchestratorSettings = {
		lines: 2,
		shiftDownFirstLine: false,
		roundRegionHeightLineFit: false,
		snapHeightToLineGrid: true,
	};

	private insertionRootElement: HTMLElement;

	private parent: HTMLElement | null = null;
	private regionItem: Region | null = null;
	private trackRenderingModifiers: RenderingModifiers | null = null;
	private renderedCues: CueNode[] = [];

	private settings: OrchestratorSettings;
	private shiftDownFirstLine: boolean = false;
	private animatedElements: HTMLElement[] = [];

	public constructor(trackRegionSettings?: Region, settings?: Partial<OrchestratorSettings>) {
		const regionElement = document.createElement(ROOT_TAG_NAME) as Sub37Region;

		regionElement.dataset["trackRegionId"] = trackRegionSettings?.id ?? "";

		/**
		 * The element that allows scrolling the content of the region
		 * when the content is too long and goes on a new line, achieving
		 * Roll-up effect. It also allows Youtube-like effect to happen.
		 */
		const regionScrollElement = document.createElement("div");
		regionScrollElement.classList.add("scroll-root");

		this.insertionRootElement = regionElement.appendChild(regionScrollElement);

		this.settings = {
			...TreeOrchestrator.DEFAULT_SETTINGS,
			...settings,
			lines:
				trackRegionSettings?.lines || settings?.lines || TreeOrchestrator.DEFAULT_SETTINGS.lines,
		};
	}

	public paint(
		parent: HTMLElement,
		region?: Region,
		trackRenderingModifiers?: RenderingModifiers,
	): void {
		this.parent = parent;
		this.regionItem = region ?? null;
		this.trackRenderingModifiers = trackRenderingModifiers ?? null;

		let [originX, originY] = region?.getOrigin(parent.offsetWidth, parent.offsetHeight) ?? [
			"0%",
			"70%",
		];

		if (typeof originX === "number" || !UNIT_REGEX.test(originX)) {
			originX = `${originX}%`;
		}

		if (typeof originY === "number" || !UNIT_REGEX.test(originY)) {
			originY = `${originY}%`;
		}

		/**
		 * An authored height is an height expressed by
		 * the document for the region. When not available, it fallbacks
		 * to height derived by lines.
		 */
		const authoredHeight =
			typeof region?.height === "number" ? `${region.height}%` : region?.height;

		let regionHeight = authoredHeight ?? `${this.settings.lines * DEFAULT_LINE_HEIGHT_EM}em`;

		if (!authoredHeight && this.settings.roundRegionHeightLineFit) {
			const em = parseFloat(regionHeight);
			const rounded = Math.ceil(em / DEFAULT_LINE_HEIGHT_EM) * DEFAULT_LINE_HEIGHT_EM;
			regionHeight = `${rounded}em`;
		}

		/**
		 * When authored height of the region is defined, we cannot shift down the first line,
		 * as it would break the expected result
		 */
		const shiftDownFirstLine = !authoredHeight && (this.settings.shiftDownFirstLine ?? false);

		this.shiftDownFirstLine = shiftDownFirstLine;

		const rootStyles: Partial<CSSStyleDeclaration> = {
			width: typeof region?.width === "number" ? `${region.width}%` : (region?.width ?? "100%"),
			height: regionHeight,
			left: originX,
			top: originY,
		};

		Object.assign(this.root.style, rootStyles);
		this.root.applyEntities(region?.entities ?? []);

		if (trackRenderingModifiers) {
			const modifiersElement = document.createElement("div");
			modifiersElement.classList.add("rendering-modifier");

			const styles: Partial<CSSStyleDeclaration> = {
				position: "relative",
				width: `${trackRenderingModifiers.width}%`,
				left: `${trackRenderingModifiers.leftOffset}%`,
				textAlign: trackRenderingModifiers.textAlignment,
			};

			Object.assign(modifiersElement.style, styles);
			this.insertionRootElement.appendChild(modifiersElement);
		}
	}

	public remove(): void {
		this.root.remove();
	}

	public get root(): Sub37Region {
		let root: HTMLElement = this.insertionRootElement;

		while (root.tagName.toLowerCase() !== ROOT_TAG_NAME) {
			root = root.parentElement!;
		}

		return root as Sub37Region;
	}

	public wipeTree(): void {
		for (let node: Node | null; (node = this.insertionRootElement.firstChild); ) {
			this.insertionRootElement.removeChild(node);
		}

		this.animatedElements = [];
	}

	public updateSettings(updatedSettings: Partial<OrchestratorSettings>): void {
		Object.assign(this.settings, updatedSettings);

		if (!this.parent) {
			/**
			 * This regions has never been painted yet.
			 */
			return;
		}

		this.wipeTree();

		this.paint(
			this.parent!,
			this.regionItem ?? undefined,
			this.trackRenderingModifiers ?? undefined,
		);

		this.renderCuesToHTML(this.renderedCues);
	}

	public renderCuesToHTML(cueNodes: CueNode[]): void {
		this.renderedCues = cueNodes;

		const cues: CueNode[] = [];

		for (let i = 0; i < cueNodes.length; i++) {
			const cueNode = cueNodes[i]!;

			if (!cueNode.content.length) {
				continue;
			}

			cues.push(...splitCueNodeByBreakpoints(cueNode));
		}

		let latestCueId = "";
		let latestNode: HTMLElement | undefined = undefined;
		let latestHeight: number = 0;
		const hasScaledText = cueNodes.some((cue) => getGlyphScale(cue) !== undefined);
		let measured: ReturnType<typeof measureScaledRun> | undefined;

		/**
		 * This assumes we have wiped the tree before
		 */
		const renderingRoot = (this.insertionRootElement.lastChild ??
			this.insertionRootElement) as HTMLElement;

		const animationKeyframesStyleElement = document.createElement("style");

		for (let i = 0; i < cues.length; i++) {
			const cue = cues[i]!;

			if (latestCueId !== cue.id) {
				latestNode = undefined;
				latestHeight = 0;
			}

			/**
			 * Checking first the difference between the
			 * entities of two cues. Such index will be used
			 * as insertion point of the structure inside
			 * the line.
			 */

			const firstDifferentEntityIndex = getCueNodeEntitiesDifferenceIndex(cue, cues[i - 1]);
			const [cueRootDomNode, textNode, cueKeyframesCSS] = getCueNodeFragmentSubtree(
				cue,
				firstDifferentEntityIndex,
				(element) => {
					this.animatedElements.push(element);
				},
			);

			let line: HTMLElement =
				latestNode || createLine(cue.entities.filter(Entities.isLineStyleEntity));
			commitFragmentOnLine(line, cueRootDomNode, firstDifferentEntityIndex);

			if (!line.parentNode) {
				renderingRoot.appendChild(line);
			}

			if (cueKeyframesCSS) {
				animationKeyframesStyleElement.textContent += cueKeyframesCSS;
				renderingRoot.appendChild(animationKeyframesStyleElement);
			}

			/**
			 * Space character between words might be responsible
			 * for going on a new line.
			 */

			const scale = hasScaledText ? getGlyphScale(cue) : undefined;
			let advance: HTMLSpanElement | undefined;
			if (scale !== undefined) {
				if (!measured || i >= measured.end) {
					measured = measureScaledRun(cues, i, textNode, line);
				}
				advance = wrapScaledWord(textNode, scale, measured, i);
			}
			const separator =
				advance && latestNode && scale !== 0 ? document.createTextNode(" ") : undefined;
			if (separator) advance?.before(separator);
			if (!advance && i > 0) {
				textNode.textContent = `\x20${textNode.textContent}`;
			}

			const nextHeight = getLineHeight(line);
			const shouldCreateNewLine = latestHeight > 0 && nextHeight >= latestHeight * 2;

			if (shouldCreateNewLine) {
				separator?.remove();
				let textParentNode = (advance ?? textNode).parentNode as HTMLElement;
				const [subTreeClone] = wrapIntoEntitiesDocumentFragment(
					advance ?? textNode,
					cue.entities,
					(element) => {
						this.animatedElements.push(element);
					},
				);

				line = createLine(cue.entities.filter(Entities.isLineStyleEntity));
				commitFragmentOnLine(line, subTreeClone, cue.entities.length);

				while (!textParentNode.childNodes.length) {
					/** Cleaning up empty parents */
					const node = textParentNode;
					textParentNode = textParentNode.parentNode as HTMLElement;
					node.remove();
				}

				if (textNode.textContent[0] === "\x20") {
					textNode.textContent = textNode.textContent.slice(1);
				}

				renderingRoot.appendChild(line);
			}

			if (nextHeight >= latestHeight * 2) {
				/**
				 * Height might change of a few PXs due to tags like <ruby> + <rt>.
				 * We only want to track if a line height changes to take a whole new
				 * line space.
				 */
				latestHeight = hasScaledText && shouldCreateNewLine ? getLineHeight(line) : nextHeight;
				if (scale !== undefined && line.firstElementChild) {
					const lineHeight = parseFloat(getComputedStyle(line.firstElementChild).lineHeight);
					if (latestHeight >= 2 * lineHeight) latestHeight = lineHeight;
				}
			}

			latestCueId = cue.id;
			latestNode = line;
		}

		/**
		 * To achieve a Youtube-like subtitle effect, when a cue is alone
		 * is it translated to the bottom of the X visible rows. Hence, we
		 * need to traslate vertically the whole block in steps of one line's
		 * height starting from the original height and then going negatively.
		 *
		 * If height is 1.5, for example:
		 *
		 * 1.5 -> 0 -> -1.5 -> -3 -> -4.5
		 */

		if (renderingRoot.children.length) {
			const {
				children: { length: childrenAmount },
			} = renderingRoot;

			/**
			 * We need to obtain the number of rows we should scroll of.
			 * When we are exceeding visible lines, the number will be
			 * negative.
			 *
			 * (-CHILDREN_AMOUNT + VISIBLE_LINES)
			 *
			 * (-1) + 2 =  1  =>  1.5 *  1 =  1.5
			 * (-2) + 2 =  0  =>  1.5 *  0 =  0.0
			 * (-3) + 2 = -1  =>  1.5 * -1 = -1.5
			 * (-4) + 2 = -2  =>  1.5 * -2 = -3.0
			 *
			 * We have to limit the upper bound limit to prevent issues with
			 * overflow and scrolling. 1 if we want to simulate Youtube,
			 * 0 otherwise.
			 */

			const visibleLines = this.settings.lines;

			/**
			 * When we have two or more visible lines available and only one child (one line),
			 * we can apply an offset that increases (1) or leaves unchanged (0) the number of
			 * lines to scroll.
			 */
			const shiftDownOffset = Number(
				this.shiftDownFirstLine && childrenAmount === 1 && visibleLines > 1,
			);

			const linesToBeScrolled = Math.min(shiftDownOffset, -childrenAmount + visibleLines);

			if (this.settings.snapHeightToLineGrid && latestHeight > 0) {
				const wholeLines = Math.round(this.root.offsetHeight / latestHeight);

				if (wholeLines > 0) {
					this.root.style.height = `${wholeLines * latestHeight}px`;
				}
			}

			let translateStep =
				latestHeight > 0 ? `${latestHeight * linesToBeScrolled}px` : `${1.5 * linesToBeScrolled}em`;

			// A scaled word can occupy several visual rows in a single paragraph.
			// Scroll by the measured overflow instead of counting those paragraphs.
			if (hasScaledText && this.root.clientHeight > 0 && !shiftDownOffset) {
				translateStep = `${Math.min(0, this.root.clientHeight - renderingRoot.offsetHeight)}px`;
			}

			this.insertionRootElement.style.transform = `translateY(${translateStep})`;

			if (linesToBeScrolled <= 0) {
				const transformCSS = `transform ${LINES_TRANSITION_TIME_MS}ms cubic-bezier(0.25, 0.46, 0.2, 1.0) 0s`;
				this.insertionRootElement.style.transition = transformCSS;
			}
		}
	}

	public setAnimationActivity(active: boolean) {
		for (const element of this.animatedElements) {
			element.style.animationPlayState = active ? "running" : "paused";
		}
	}
}

function splitCueNodeByBreakpoints(cueNode: CueNode): CueNode[] {
	let nextVariationId: string = "";
	let previousContentBreakIndex: number = 0;
	const cues: CueNode[] = [];

	/**
	 * A cue ending with a new line characters means that the next cue
	 * will have to be rendered on a different line. This means that
	 * all the subcues of this cue will have to have the same variation
	 * ID, unless one of them has a new line character.
	 */
	if (cueNode.content.endsWith("\x0A")) {
		nextVariationId = `${Math.floor(Math.random() * 3700)}`;
	}

	for (let i = 0; i < cueNode.content.length; i++) {
		if (!shouldCueNodeBreak(cueNode.content, i)) {
			continue;
		}

		const content = cueNode.content.substring(previousContentBreakIndex, i + 1).trim();

		const cue = Object.create(cueNode, {
			content: {
				value: content,
			},
		});

		if (nextVariationId) {
			/**
			 * Hopefully, generated ID won't clash with another cue coming from
			 * the same parent.
			 */
			cue.id = `${cue.id}/${nextVariationId}`;
		}

		/**
		 * If we detect a new line, we want to force the creation
		 * of a new line on the next content. So we increase the variation
		 * so that rendering will break line on a different cue id.
		 */

		if (cueNode.content[i] === "\x0A" && !cueNode.content.endsWith("\x0A")) {
			nextVariationId = `${Math.floor(Math.random() * 3700)}`;
		}

		cues.push(cue);

		previousContentBreakIndex = i + 1;
	}

	return cues;
}

function shouldCueNodeBreak(cueNodeContent: string, currentIndex: number): boolean {
	const char = cueNodeContent[currentIndex]!;

	return isCharacterWhitespace(char) || isCueContentEnd(cueNodeContent, currentIndex);
}

function isCharacterWhitespace(char: string): boolean {
	return char === "\x20" || char === "\x09" || char === "\x0C" || char === "\x0A";
}

function isCueContentEnd(cueNodeContent: string, index: number): boolean {
	return cueNodeContent.length - 1 === index;
}

function commitFragmentOnLine(lineRootNode: Node, cueSubTreeRoot: Node, diffDepth: number): void {
	getNodeAtDepth(diffDepth, lineRootNode.lastChild!).appendChild(cueSubTreeRoot);
}

function createLine(lineEntities: Entities.LineStyleEntity[]): HTMLElement {
	/**
	 * LineNode is needed to have an precise place
	 * where to put block styles.
	 */
	const lineNode = document.createElement("p");
	lineNode.classList.add("line-block");

	const lineStylesEntries = Object.assign({}, ...lineEntities.map((e) => e.styles));

	for (const [key, value] of Object.entries(lineStylesEntries)) {
		lineNode.style.cssText += `${key}:${value};`;

		/**
		 * FCC 47 CFR § 79.103 mandates user settings to be able to override authored ones,
		 * so we need to make sure that some important styles can be overridden by users.
		 *
		 * Here below, we suppress our internal styles when authored styles are present.
		 */
		if (key === "background-color") {
			lineNode.style.setProperty("--s37__internal__bgcolor", "transparent");
		}

		if (key.startsWith("padding")) {
			lineNode.style.setProperty("--s37__internal__padding", "0px");
		}
	}

	lineNode.appendChild(document.createElement("span"));
	return lineNode;
}

function getGlyphScale(cue: CueNode): number | undefined {
	for (const entity of cue.entities) {
		if (!Entities.isLocalStyleEntity(entity)) continue;
		const value = entity.styles["--s37-glyph-scale-x"];
		if (value === undefined) continue;
		const scale = Number(value);
		if (Number.isFinite(scale) && scale >= 0 && scale !== 1) return scale;
	}
	return undefined;
}

// Split words inherit from one source cue. Measure only that run, in its live
// style context, and discard the measurements after this render.
function measureScaledRun(cues: CueNode[], start: number, text: Text, line: HTMLElement) {
	const source = cues[start]!;
	const probes: HTMLSpanElement[] = [];
	let end = start;
	do {
		const probe = document.createElement("span");
		probe.style.cssText = "display:inline-block;width:max-content";
		probe.textContent = cues[end++]!.content;
		probes.push(probe);
	} while (
		end < cues.length &&
		cues[end]!.entities === source.entities &&
		cues[end]!.id === source.id
	);

	const box = document.createElement("span");
	box.setAttribute("aria-hidden", "true");
	box.style.cssText = "position:absolute;visibility:hidden";
	for (const probe of probes) box.append(probe);
	text.before(box);
	const widths = probes.map((probe) => parseFloat(getComputedStyle(probe).width));
	const rtl = getComputedStyle(box).direction === "rtl";
	const lineStyle = getComputedStyle(line);
	const row = getComputedStyle(line.firstElementChild!);
	const available =
		line.clientWidth -
		parseFloat(lineStyle.paddingLeft) -
		parseFloat(lineStyle.paddingRight) -
		parseFloat(row.paddingLeft) -
		parseFloat(row.paddingRight);
	box.remove();
	return { start, end, widths, rtl, available, probes };
}

function wrapScaledWord(
	text: Text,
	scale: number,
	run: ReturnType<typeof measureScaledRun>,
	index: number,
): HTMLSpanElement {
	const width = run.widths[index - run.start]!;
	const available = run.available;
	const advance = document.createElement("span");
	const glyphs = run.probes[index - run.start]!;
	text.replaceWith(advance);
	advance.append(glyphs);
	glyphs.replaceChildren(text);
	advance.style.display = "inline-block";
	glyphs.style.transformOrigin = run.rtl ? "right center" : "left center";
	glyphs.style.transform = `scaleX(${scale})`;
	if (available > 0 && width * scale > available) {
		glyphs.style.width = `${available / scale}px`;
		glyphs.style.overflowWrap = "anywhere";
		advance.style.width = `${available}px`;
	} else {
		advance.style.width = `${width * scale}px`;
	}
	return advance;
}

function getLineHeight(line: HTMLElement) {
	return Math.floor(line.offsetHeight);
}

function getNodeAtDepth(depth: number, node: Node): Node {
	let latestNodePointer: Node = node;

	while (depth > 0 && latestNodePointer.lastChild) {
		if (latestNodePointer.lastChild.nodeType !== Node.ELEMENT_NODE) {
			break;
		}

		latestNodePointer = latestNodePointer.lastChild;
		depth--;
	}

	return latestNodePointer;
}

function wrapIntoEntitiesDocumentFragment(
	rootNode: Node,
	entities: Entities.AllEntities[],
	onAnimationRegister: (element: HTMLElement) => void,
): [element: Node, keyframeString: string] {
	const fragment = new DocumentFragment();
	let latestNode: Node = rootNode;

	const styleEntities = entities
		.filter(Entities.isLocalStyleEntity)
		.flatMap((entity) => Object.entries(entity.styles));
	const tagEntities = entities.filter(Entities.isTagEntity);
	const animationEntities = entities.filter(Entities.isAnimationEntity);

	if (styleEntities.length || animationEntities.length) {
		const styleNode = document.createElement("span");

		for (const [key, value] of styleEntities) {
			switch (key) {
				case "--s37-glyph-scale-x":
					// Layout metadata consumed by getGlyphScale, never inherited CSS.
					break;
				case "color": {
					/** Otherwise user cannot override the default style and track style */
					styleNode.style.cssText += `${key}:var(${CSSVAR_TEXT_COLOR}, ${value});`;
					break;
				}

				default: {
					styleNode.style.cssText += `${key}:${value};`;
				}
			}
		}

		if (animationEntities.length) {
			styleNode.style.animation = animationEntities.map(buildAnimationShorthand).join(", ");
			onAnimationRegister(styleNode);
		}

		styleNode.appendChild(latestNode);
		latestNode = styleNode;
	}

	/**
	 * Rebuilding the Document from the last entity
	 * in order to encapsule one into another, and
	 * wrap the final root node inside them all.
	 */

	for (let i = tagEntities.length - 1; i >= 0; i--) {
		const entity = tagEntities[i]!;

		const node = getHTMLElementByEntity(entity);

		if (!node) {
			continue;
		}

		node.appendChild(latestNode);
		latestNode = node;
	}

	fragment.appendChild(latestNode);
	return [fragment, buildKeyframesCSS(animationEntities)];
}

const TAG_TYPE_ENTITY_DOM_MAP = {
	[Entities.TagType.BOLD]: (_entity: Entities.TagEntity) => document.createElement("b"),
	[Entities.TagType.ITALIC]: (_entity: Entities.TagEntity) => document.createElement("i"),
	[Entities.TagType.UNDERLINE]: (_entity: Entities.TagEntity) => document.createElement("u"),
	[Entities.TagType.RT]: (_entity: Entities.TagEntity) => document.createElement("rt"),
	[Entities.TagType.RUBY]: (_entity: Entities.TagEntity) => document.createElement("ruby"),
	[Entities.TagType.SPAN]: (_entity: Entities.TagEntity) => document.createElement("span"),
} as const;

function getHTMLElementByEntity(entity: Entities.TagEntity): HTMLElement | undefined {
	const elementProcessor =
		TAG_TYPE_ENTITY_DOM_MAP[entity.tagType] || TAG_TYPE_ENTITY_DOM_MAP[Entities.TagType.SPAN];

	const element: HTMLElement = elementProcessor(entity);

	if (!element) {
		return undefined;
	}

	for (let [key, value] of entity.attributes) {
		element.setAttribute(key, value ? value : "");
	}

	for (const className of entity.classes) {
		element.classList.add(className);
	}

	return element;
}

/**
 * Compares two cues and retrieves the index (which
 * is the DOM line depth level) at which the first
 * different entity should be inserted.
 *
 * Entities should always be in the same and same
 * position when they are in similar cues in order
 * for rendering to work properly.
 *
 * @param currentCue
 * @param previousCue
 * @returns
 */
function getCueNodeEntitiesDifferenceIndex(currentCue: CueNode, previousCue?: CueNode): number {
	if (!currentCue.entities.length || !previousCue?.entities.length) {
		return 0;
	}

	/**
	 * We change the cue ID when we find
	 * a new line
	 */
	if (currentCue.id !== previousCue.id) {
		return 0;
	}

	let entityDifferenceIndex = 0;

	const currentEntities = currentCue.entities.filter(isTagEntityOrLocalStyleOrAnimationEntity);
	const previousEntities = previousCue.entities.filter(isTagEntityOrLocalStyleOrAnimationEntity);

	const longestCueEntitiesLength = Math.max(currentEntities.length, previousEntities.length);

	for (let i = entityDifferenceIndex; i < longestCueEntitiesLength; i++, entityDifferenceIndex++) {
		if (!currentEntities[i] || !previousEntities[i]) {
			break;
		}

		const currentCueEntity = currentEntities[i]!;
		const previousCueEntity = previousEntities[i]!;

		if (currentCueEntity !== previousCueEntity) {
			break;
		}

		if (
			Entities.isTagEntity(currentCueEntity) &&
			// this is always true for the condition above
			// but typescript doesn't know it and keeps throwing error
			Entities.isTagEntity(previousCueEntity) &&
			currentCueEntity.tagType !== previousCueEntity.tagType
		) {
			break;
		}
	}

	return entityDifferenceIndex;
}

/**
 * Given a cue, retrieves the DocumentFragment
 * with entities of its text content.
 *
 * @param currentCue
 * @param entityDifferenceIndex
 * @returns A tuple containing the whole fragment
 * 					and the wrapped textNode
 */
function getCueNodeFragmentSubtree(
	currentCue: CueNode,
	entityDifferenceIndex: number,
	onAnimationRegister: (element: HTMLElement) => void,
): [root: Node, textNode: Text, keyframesCSS: string] {
	const textNode = document.createTextNode(currentCue.content);

	const filteredEntities = currentCue.entities
		.filter(isTagEntityOrLocalStyleOrAnimationEntity)
		.slice(entityDifferenceIndex);

	const [fragment, keyframesCSS] = wrapIntoEntitiesDocumentFragment(
		textNode,
		filteredEntities,
		onAnimationRegister,
	);
	return [fragment, textNode, keyframesCSS];
}

function isTagEntityOrLocalStyleOrAnimationEntity(
	entity: Entities.AllEntities,
): entity is Entities.TagEntity | Entities.LocalStyleEntity | Entities.AnimationEntity {
	return (
		Entities.isTagEntity(entity) ||
		Entities.isLocalStyleEntity(entity) ||
		Entities.isAnimationEntity(entity)
	);
}
