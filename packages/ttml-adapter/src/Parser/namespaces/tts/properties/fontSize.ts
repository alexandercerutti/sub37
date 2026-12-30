import type { Scope } from "../../../Scope/Scope.js";
import type { PropertiesCollection, SupportedCSSProperties } from "../../../parseStyle.js";
import { alias } from "../structure/derivables/alias.js";
import type { InferDerivableValue } from "../../../structure/grammar.js";
import { FontSizeGrammar } from "../syntax/font-size.js";
import { type Length, toLength } from "../primitives/length.js";
import { readScopeDocumentContext } from "../../../Scope/DocumentContext.js";
import { getCellScalarPixelConversion, isCellScalar } from "../primitives/cell.js";
import { createUnit } from "../../../Unit.js";

export const Grammar = alias("tts:fontSize", FontSizeGrammar);

// https://w3c.github.io/ttml2/#style-attribute-fontSize
// Keep both dimensions until the span's inherited styles
// have been resolved. Scaling a paragraph or region would also scale its layout.
export function cssTransform(
	scope: Scope,
	value: InferDerivableValue<typeof FontSizeGrammar>,
	element: string,
): PropertiesCollection<["font-size"]> | PropertiesCollection<["font-size", "--s37-font-width"]> {
	const context = readScopeDocumentContext(scope);
	if (!context) return null;

	const { "ttp:cellResolution": grid, "tts:extent": extent } = context.attributes;
	const horizontal = value[0].value;
	const vertical = value[1]?.value;

	function resolve(length: Length, axis: 0 | 1): Length | null {
		if (isCellScalar(length)) {
			return extent && grid[axis]
				? getCellScalarPixelConversion(extent[axis], grid[axis], length)
				: null;
		}
		if (vertical && (length.metric === "rw" || length.metric === "rh")) {
			const dimension = extent?.[length.metric === "rw" ? 0 : 1];
			return dimension ? createUnit((dimension.value * length.value) / 100, "px") : null;
		}
		return length;
	}

	// Different units are invalid. Preserve the adapter's initial 1c fallback.
	if (vertical && horizontal.metric !== vertical.metric) {
		const initial = resolve(createUnit(1, "c"), 1);
		return initial ? [["font-size", initial.toString()]] : null;
	}

	const height = resolve(vertical ?? horizontal, 1);
	if (!height) return null;
	if (!vertical || element !== "span") return [["font-size", height.toString()]];

	const width = resolve(horizontal, 0);
	return width
		? [
				["font-size", height.toString()],
				["--s37-font-width", width.toString()],
			]
		: null;
}

export function resolveRelativeFontSize(
	styles: SupportedCSSProperties,
	parent: SupportedCSSProperties,
	scope: Scope,
	isRegion = false,
) {
	const height = toLength(styles["font-size"]!);
	if (!height || (height.metric !== "%" && height.metric !== "em")) return;

	let base = toLength(parent["font-size"] ?? "");
	let baseWidth = toLength(parent["--s37-font-width"] ?? "") ?? base;
	if (!base || isRegion) {
		// Region percentages refer to the cell. Elsewhere the initial size is a single 1c.
		const context = readScopeDocumentContext(scope);
		if (!context) return;
		const {
			"ttp:cellResolution": [columns, rows],
			"tts:extent": extent,
		} = context.attributes;
		if (!extent || !columns || !rows) return;
		base = createUnit(extent[1].value / rows, "px");
		baseWidth = isRegion ? createUnit(extent[0].value / columns, "px") : base;
	}

	const divisor = height.metric === "%" ? 100 : 1;
	styles["font-size"] = createUnit((base.value * height.value) / divisor, base.metric).toString();
	const width = styles["--s37-font-width"];
	if (width && baseWidth) {
		styles["--s37-font-width"] = createUnit(
			(baseWidth.value * parseFloat(width)) / divisor,
			baseWidth.metric,
		).toString();
	}
}

export function validateAnimation(
	_keyframes: InferDerivableValue<typeof FontSizeGrammar>[],
	animationType: "discrete" | "continuous",
): boolean {
	return animationType === "discrete";
}
