import { describe, expect, it } from "@jest/globals";
import { resolveStyleDefinitionByName } from "../../../lib/Parser/parseStyle.js";
import { parseAttributeValue } from "../../../lib/Parser/grammar/parseAttributeValue.js";

const def = resolveStyleDefinitionByName("tts:textOutline");

function toCSS(input) {
	return def.toCSS(null, parseAttributeValue(def.syntax, input), "span");
}

describe("textOutline", () => {
	describe("toCSS", () => {
		it("does not repeat the length metric on the thickness", () => {
			expect(toCSS("black 2px")).toEqual([
				["text-shadow", "1px 1px 0px black"],
				["-webkit-text-stroke", "2px black"],
			]);
		});

		it("does not repeat the length metric on the blur radius", () => {
			expect(toCSS("red 2px 3px")).toEqual([
				["text-shadow", "1px 1px 3px red"],
				["-webkit-text-stroke", "2px red"],
			]);
		});

		it("falls back to currentColor when no color is specified", () => {
			expect(toCSS("2px")).toEqual([
				["text-shadow", "1px 1px 0px currentColor"],
				["-webkit-text-stroke", "2px currentColor"],
			]);
		});
	});
});
