// @ts-check

import { describe, it, expect } from "@jest/globals";
import { Tokenizer } from "../../lib/Parser/Tokenizer.js";
import { Token, TokenType } from "../../lib/Parser/Token.js";

describe("Tokenizer", () => {
	describe("Tokenization", () => {
		it("should return a ProcessingInstruction, if available", () => {
			const content = `
			<?xml version="1.0" encoding="UTF-8" standalone="no"?>
			`;
			const tokenizer = new Tokenizer(content, (error) => {});
			const result = tokenizer.nextToken();

			expect(result).not.toBeNull();
			expect(result).toBeInstanceOf(Token);
			expect(result?.type).toBe(TokenType.PROCESSING_INSTRUCTION);

			/**
			 * We expect these two tests to fail, if one day we'll start
			 * to support ProcessingInstruction validation
			 */
			expect(result?.content).toBe("ProcessingInstruction");
			expect(result?.attributes).toEqual({});
		});

		it("should return a ValidationEntity, if available", () => {
			// Space on purpose
			const content = `
						<!ENTITY d "&#xD;">
				<!ENTITY a "&#xA;">
				<!ENTITY da "&#xD;&#xA;">
			`;
			const tokenizer = new Tokenizer(content, (error) => {});
			const result = tokenizer.nextToken();

			expect(result).not.toBeNull();
			expect(result).toBeInstanceOf(Token);
			expect(result?.type).toBe(TokenType.VALIDATION_ENTITY);

			/**
			 * We expect these two tests to fail, if one day we'll start
			 * to support ValidationEntity validation
			 */
			expect(result?.content).toBe("ValidationEntity");
			expect(result?.attributes).toEqual({});
		});

		it("should return a CData, if available", () => {
			const content = `
				<![CDATA[<greeting>Hello, world!</greeting>]]> 
			`;
			const tokenizer = new Tokenizer(content, (error) => {});
			const result = tokenizer.nextToken();

			expect(result).not.toBeNull();
			expect(result).toBeInstanceOf(Token);
			expect(result?.type).toBe(TokenType.CDATA);

			/**
			 * We expect these two tests to fail, if one day we'll start
			 * to support CDATA validation
			 */
			expect(result?.content).toBe("CDATA Tag");
			expect(result?.attributes).toEqual({});
		});

		it("should return a Comment, if available", () => {
			const content = `
				<!-- I'm just a useless comment. Don't you feel a bit like me? -->
			`;
			const tokenizer = new Tokenizer(content, (error) => {});
			const result = tokenizer.nextToken();

			expect(result).not.toBeNull();
			expect(result).toBeInstanceOf(Token);
			expect(result?.type).toBe(TokenType.COMMENT);
			expect(result?.content).toBe("Comment Tag");
			expect(result?.attributes).toEqual({});
		});

		it("should return an empty tag with all of its attributes", () => {
			const content = `
				<style
					xml:id="s1"
					tts:color="white"
					tts:fontFamily="proportionalSansSerif"
					tts:fontSize="22px"
					tts:textAlign="center"
				/>
			`;
			const tokenizer = new Tokenizer(content, (error) => {});
			const result = tokenizer.nextToken();

			expect(result).not.toBeNull();
			expect(result).toBeInstanceOf(Token);
			expect(result?.type).toBe(TokenType.START_TAG);
			expect(result?.content).toBe("style");
			expect(result?.attributes).toEqual({
				"xml:id": "s1",
				"tts:color": "white",
				"tts:fontFamily": "proportionalSansSerif",
				"tts:fontSize": "22px",
				"tts:textAlign": "center",
			});
		});

		it("should return a couple of tags with all of their attributes (with children)", () => {
			/**
			 * For XML specification, having tabs and spaces
			 * in strings (like after the parenthesis), is allowed.
			 *
			 * So, when testing, we might check them too. Yeah, they
			 * would suck in a content.
			 * Also having a bracket on a new line would suck, but it
			 * is more readable here.
			 */
			const content = `
				<p begin="342010001t" end="365370003t"
				region="region_00" tts:extent="35.00% 5.33%"
				tts:origin="30.00% 79.29%" xml:id="subtitle1"
				>
					(alarm beeping,<strong>Jane gasps</strong>)
				</p>
			`;
			const tokenizer = new Tokenizer(content, (error) => {});

			/**
			 * @type {Token[]}
			 */
			const tokens = [];

			/**
			 * @type {Token | null}
			 */

			let token;

			while ((token = tokenizer.nextToken()) !== null) {
				tokens.push(token);
			}

			const [
				pStartToken,
				stringToken1,
				strongStartToken,
				stringToken2,
				strongEndToken,
				stringToken3,
				pEndToken,
			] = tokens;

			expect(pStartToken).not.toBeNull();
			expect(pStartToken).toBeInstanceOf(Token);
			expect(pStartToken?.type).toBe(TokenType.START_TAG);
			expect(pStartToken?.content).toBe("p");
			expect(pStartToken?.attributes).toMatchObject({
				begin: "342010001t",
				end: "365370003t",
				region: "region_00",
				"tts:extent": "35.00% 5.33%",
				"tts:origin": "30.00% 79.29%",
				"xml:id": "subtitle1",
			});

			expect(stringToken1).not.toBeNull();
			expect(stringToken1).toBeInstanceOf(Token);
			expect(stringToken1?.type).toBe(TokenType.STRING);
			expect(stringToken1?.content).toBe("(alarm beeping,");
			expect(stringToken1?.attributes).toMatchObject({});

			expect(strongStartToken).not.toBeNull();
			expect(strongStartToken).toBeInstanceOf(Token);
			expect(strongStartToken?.type).toBe(TokenType.START_TAG);
			expect(strongStartToken?.content).toBe("strong");
			expect(strongStartToken?.attributes).toMatchObject({});

			expect(stringToken2).not.toBeNull();
			expect(stringToken2).toBeInstanceOf(Token);
			expect(stringToken2?.type).toBe(TokenType.STRING);
			expect(stringToken2?.content).toBe("Jane gasps");
			expect(stringToken2?.attributes).toMatchObject({});

			expect(strongEndToken).not.toBeNull();
			expect(strongEndToken).toBeInstanceOf(Token);
			expect(strongEndToken?.type).toBe(TokenType.END_TAG);
			expect(strongEndToken?.content).toBe("strong");
			expect(strongEndToken?.attributes).toMatchObject({});

			expect(stringToken3).not.toBeNull();
			expect(stringToken3).toBeInstanceOf(Token);
			expect(stringToken3?.type).toBe(TokenType.STRING);
			expect(stringToken3?.content).toBe(")");
			expect(stringToken3?.attributes).toMatchObject({});

			expect(pEndToken).not.toBeNull();
			expect(pEndToken).toBeInstanceOf(Token);
			expect(pEndToken?.type).toBe(TokenType.END_TAG);
			expect(pEndToken?.content).toBe("p");
			expect(pEndToken?.attributes).toMatchObject({});
		});

		it("should return a couple of tags with all of their attributes (no children)", () => {
			const content = `<p begin="342010001t" xml:id="subtitle1"></p>`;
			const tokenizer = new Tokenizer(content, (error) => {});
			const [startToken, endToken] = [tokenizer.nextToken(), tokenizer.nextToken()];

			expect(startToken).not.toBeNull();
			expect(startToken).toBeInstanceOf(Token);
			expect(startToken?.type).toBe(TokenType.START_TAG);
			expect(startToken?.content).toBe("p");
			expect(startToken?.attributes).toEqual({
				begin: "342010001t",
				"xml:id": "subtitle1",
			});

			expect(endToken).not.toBeNull();
			expect(endToken).toBeInstanceOf(Token);
			expect(endToken?.type).toBe(TokenType.END_TAG);
			expect(endToken?.content).toBe("p");
			expect(endToken?.attributes).toEqual({});
		});

		it("should accept a token with an attribute surrounded by spaces", () => {
			const content = `<p begin = "342010001t" xml:id="subtitle1"></p>`;
			const tokenizer = new Tokenizer(content, (error) => {});
			const startToken = tokenizer.nextToken();

			expect(startToken).not.toBeNull();
			expect(startToken).toBeInstanceOf(Token);
			expect(startToken?.type).toBe(TokenType.START_TAG);
			expect(startToken?.attributes["begin"]).not.toBeUndefined();
			expect(startToken?.attributes["begin"]).toBe("342010001t");
		});

		it("should accept a token with an attribute on a new line and should get rid of useless spaces and whitelines", () => {
			const content = `<p begin   =   
				"342010001t
			"
			xml:id="subtitle1"></p>`;
			const tokenizer = new Tokenizer(content, (error) => {});
			const startToken = tokenizer.nextToken();

			expect(startToken).not.toBeNull();
			expect(startToken).toBeInstanceOf(Token);
			expect(startToken?.type).toBe(TokenType.START_TAG);
			expect(startToken?.attributes["begin"]).not.toBeUndefined();
			expect(startToken?.attributes["begin"]).toBe("342010001t");
		});

		it("should return a string without leading and trailing padding before a tag closing", () => {
			const content = `
				<tt xml:lang="" xmlns="http://www.w3.org/ns/ttml">
					<body>
						<div begin="5s" dur="10s">
						<p>
							<region tts:extent="540px 100px" tts:origin="50px 339px"/>
								Some Content
							</p>
						</div>
					</body>
				</tt>
			`;

			const tokenizer = new Tokenizer(content, (error) => {});

			let token;
			let tokens = [];

			while ((token = tokenizer.nextToken())) {
				tokens.push(token);
			}

			const [_tt, _body, _div, _p, _region, _regionEnd, stringToken] = tokens;

			expect(stringToken).toMatchObject({
				content: "Some Content",
			});
		});

		it("should correctly parse an attribute whose value is a single character", () => {
			const content = `<set repeatCount="2"/>`;
			const tokenizer = new Tokenizer(content, (error) => {});
			const result = tokenizer.nextToken();

			expect(result).not.toBeNull();
			expect(result).toBeInstanceOf(Token);
			expect(result?.type).toBe(TokenType.START_TAG);
			expect(result?.attributes["repeatCount"]).toBe("2");
		});

		it("should decode predefined named entities in text content", () => {
			const tokenizer = new Tokenizer(`<p>Hello &amp; World</p>`, (error) => {});
			tokenizer.nextToken(); // <p>
			const string = tokenizer.nextToken();

			expect(string?.type).toBe(TokenType.STRING);
			expect(string?.content).toBe("Hello & World");
		});

		it("should decode multiple predefined named entities in the same text node", () => {
			const tokenizer = new Tokenizer(`<p>&lt;strong&gt;</p>`, (error) => {});
			tokenizer.nextToken(); // <p>
			const string = tokenizer.nextToken();

			expect(string?.type).toBe(TokenType.STRING);
			expect(string?.content).toBe("<strong>");
		});

		it("should decode predefined named entities in attribute values", () => {
			const tokenizer = new Tokenizer(`<p xml:id="a&amp;b"/>`, (error) => {});
			const token = tokenizer.nextToken();

			expect(token?.attributes["xml:id"]).toBe("a&b");
		});

		it("should decode numeric character references in attribute values", () => {
			const tokenizer = new Tokenizer(`<p tts:color="&#x23;fff"/>`, (error) => {});
			const token = tokenizer.nextToken();

			expect(token?.attributes["tts:color"]).toBe("#fff");
		});

		it("should leave a non-terminated entity reference as literal text", () => {
			const tokenizer = new Tokenizer(`<p>&amp</p>`, (error) => {});
			tokenizer.nextToken(); // <p>
			const string = tokenizer.nextToken();

			expect(string?.type).toBe(TokenType.STRING);
			expect(string?.content).toBe("&amp");
		});

		it("should not crash on an out-of-range numeric character reference", () => {
			const tokenizer = new Tokenizer(`<p>&#x200000;</p>`, (error) => {});
			tokenizer.nextToken(); // <p>
			const string = tokenizer.nextToken();

			expect(string?.type).toBe(TokenType.STRING);
			expect(string?.content).toBe("&#x200000;");
		});
	});

	describe("String token (DATA state)", () => {
		/**
		 * Single-character text content is the minimal case for DATA state.
		 * The cursor lands on '<' immediately after consuming the first char
		 * in UNKNOWN_CONTENT, so the DATA state must detect end-of-text
		 * without first accumulating '<' into the result.
		 */
		it("should tokenize a single-character text node", () => {
			const content = `<p>A</p>`;
			const tokenizer = new Tokenizer(content, (error) => {});

			const start = tokenizer.nextToken();
			const string = tokenizer.nextToken();
			const end = tokenizer.nextToken();

			expect(string?.type).toBe(TokenType.STRING);
			expect(string?.content).toBe("A");

			/* cursor must not have consumed the '<', so end tag follows cleanly */
			expect(end?.type).toBe(TokenType.END_TAG);
			expect(end?.content).toBe("p");
		});

		it("should tokenize consecutive single-character siblings without contamination", () => {
			const content = `<div><p>A</p><p>B</p><p>C</p></div>`;
			const tokenizer = new Tokenizer(content, (error) => {});

			/** @type {import("../../lib/Parser/Token.js").Token[]} */
			const tokens = [];
			let token;
			while ((token = tokenizer.nextToken())) {
				tokens.push(token);
			}

			const strings = tokens.filter((t) => t.type === TokenType.STRING);

			expect(strings).toHaveLength(3);
			expect(strings[0].content).toBe("A");
			expect(strings[1].content).toBe("B");
			expect(strings[2].content).toBe("C");
		});

		it("should tokenize multi-character text followed immediately by a closing tag", () => {
			const content = `<p>Hello</p>`;
			const tokenizer = new Tokenizer(content, (error) => {});

			tokenizer.nextToken(); // <p>
			const string = tokenizer.nextToken();
			const end = tokenizer.nextToken();

			expect(string?.type).toBe(TokenType.STRING);
			expect(string?.content).toBe("Hello");
			expect(end?.type).toBe(TokenType.END_TAG);
			expect(end?.content).toBe("p");
		});

		it("should not include tag markup in the string token content", () => {
			const content = `<p>X</p>`;
			const tokenizer = new Tokenizer(content, (error) => {});

			tokenizer.nextToken(); // <p>
			const string = tokenizer.nextToken();

			expect(string?.content).not.toContain("<");
			expect(string?.content).not.toContain("/");
			expect(string?.content).not.toContain(">");
		});
	});

	describe("Multi-line formatting", () => {
		/*
		 * Real TTML files put every attribute on its own line with indentation.
		 * The whitespace that accumulates in `result` before the state machine
		 * reaches START_TAG or END_TAG must not bleed into tag names or
		 * attribute names/values.
		 */
		it("should parse tag names and attributes correctly when each attribute is on its own indented line", () => {
			const content = `<p
	begin="0s"
	end="5s"
	xml:id="sub1"
>
	<span
		tts:color="white"
	>Hello</span>
</p>`;
			const tokenizer = new Tokenizer(content, (error) => {});
			/** @type {import("../../lib/Parser/Token.js").Token[]} */
			const tokens = [];
			let token;
			while ((token = tokenizer.nextToken())) {
				tokens.push(token);
			}

			const [pStart, spanStart, stringToken, spanEnd, pEnd] = tokens;

			expect(pStart?.type).toBe(TokenType.START_TAG);
			expect(pStart?.content).toBe("p");
			expect(pStart?.attributes).toEqual({
				begin: "0s",
				end: "5s",
				"xml:id": "sub1",
			});

			expect(spanStart?.type).toBe(TokenType.START_TAG);
			expect(spanStart?.content).toBe("span");
			expect(spanStart?.attributes).toEqual({ "tts:color": "white" });

			expect(stringToken?.type).toBe(TokenType.STRING);
			expect(stringToken?.content).toBe("Hello");

			expect(spanEnd?.type).toBe(TokenType.END_TAG);
			expect(spanEnd?.content).toBe("span");

			expect(pEnd?.type).toBe(TokenType.END_TAG);
			expect(pEnd?.content).toBe("p");
		});

		it("should not bleed indentation whitespace into tag names when xml:space is preserve", () => {
			/*
			 * xml:space="preserve" causes inter-element whitespace to be
			 * accumulated into `result` in UNKNOWN_CONTENT. The reset of
			 * `result` on START_TAG and END_TAG entry must discard it so
			 * tag names are never contaminated.
			 */
			const content = `<p xml:space="preserve">
	<span>Hello </span>
	<span> World</span>
</p>`;
			const tokenizer = new Tokenizer(content, (error) => {});
			/** @type {import("../../lib/Parser/Token.js").Token[]} */
			const tokens = [];
			let token;
			while ((token = tokenizer.nextToken())) {
				tokens.push(token);
			}

			const startTags = tokens.filter((t) => t.type === TokenType.START_TAG);
			const endTags = tokens.filter((t) => t.type === TokenType.END_TAG);
			const strings = tokens.filter((t) => t.type === TokenType.STRING);

			expect(startTags.map((t) => t.content)).toEqual(["p", "span", "span"]);
			expect(endTags.map((t) => t.content)).toEqual(["span", "span", "p"]);

			/* intra-element spaces are preserved, indentation is not emitted as content */
			expect(strings[0].content).toBe("Hello ");
			expect(strings[1].content).toBe(" World");
		});
	});

	describe("xml:space", () => {
		/**
		 * @param {string} xml
		 * @returns
		 */
		function tokenize(xml) {
			const tokenizer = new Tokenizer(xml, (error) => {});
			/** @type {import("../../lib/Parser/Token.js").Token[]} */
			const tokens = [];
			let token;
			while ((token = tokenizer.nextToken())) {
				tokens.push(token);
			}
			return tokens;
		}

		/*
		 * xml:space is an XML-standard attribute with two values:
		 *   "default"  — trim leading/trailing whitespace from text nodes
		 *   "preserve" — keep whitespace verbatim
		 *
		 * It is inherited: setting it on a parent applies to all descendants
		 * unless overridden.  The tests below use flat (non-indented) XML to
		 * avoid inter-element whitespace interfering with tag-name parsing.
		 */

		it("should trim text content and preserve tag names when xml:space is default", () => {
			const tokens = tokenize(`<p xml:space="default"><span>Hello </span><span> World</span></p>`);

			const startTags = tokens.filter((t) => t.type === TokenType.START_TAG);
			const endTags = tokens.filter((t) => t.type === TokenType.END_TAG);
			const strings = tokens.filter((t) => t.type === TokenType.STRING);

			expect(startTags.map((t) => t.content)).toEqual(["p", "span", "span"]);
			expect(endTags.map((t) => t.content)).toEqual(["span", "span", "p"]);

			expect(strings).toHaveLength(2);
			expect(strings[0].content).toBe("Hello");
			expect(strings[1].content).toBe("World");
		});

		it("should preserve leading and trailing spaces and tag names when xml:space is preserve", () => {
			/*
			 * xml:space="preserve" set on <p> is inherited by both <span> children,
			 * so the trailing space after "Hello" and the leading space before "World"
			 * must survive tokenization unchanged.
			 */
			const tokens = tokenize(`<p xml:space="preserve"><span>Hello </span><span> World</span></p>`);

			const startTags = tokens.filter((t) => t.type === TokenType.START_TAG);
			const endTags = tokens.filter((t) => t.type === TokenType.END_TAG);
			const strings = tokens.filter((t) => t.type === TokenType.STRING);

			expect(startTags.map((t) => t.content)).toEqual(["p", "span", "span"]);
			expect(endTags.map((t) => t.content)).toEqual(["span", "span", "p"]);

			expect(strings).toHaveLength(2);
			expect(strings[0].content).toBe("Hello ");
			expect(strings[1].content).toBe(" World");
		});

		it("should allow a child to override xml:space back to default", () => {
			/*
			 * <p> sets preserve, but the first <span> overrides back to default.
			 * After </span> the stack unwinds to preserve, so the second span
			 * inherits preserve again.
			 */
			const tokens = tokenize(
				`<p xml:space="preserve"><span xml:space="default"> trimmed </span><span> kept </span></p>`,
			);

			const strings = tokens.filter((t) => t.type === TokenType.STRING);

			expect(strings[0].content).toBe("trimmed");
			expect(strings[1].content).toBe(" kept ");
		});
	});

	describe("Attribute value closing", () => {
		it("should report an error when a value is not closed before the end of the tag", () => {
			/** @type {Error[]} */
			const errors = [];
			const tokenizer = new Tokenizer(`<p xml:lang="en>`, (error) => errors.push(error));

			tokenizer.nextToken();

			expect(errors.length).toBe(1);
			expect(errors[0]?.message).toBe(
				`Attribute "xml:lang" value is not properly closed with """.`,
			);
		});
	});

	describe("Error severity", () => {
		it("should report a colon in an xml:id as a non-critical error", () => {
			/** @type {[message: string, critical: boolean][]} */
			const errors = [];
			const tokenizer = new Tokenizer(`<p xml:id="ns:local">`, (error, critical) =>
				errors.push([error.message, critical]),
			);

			tokenizer.nextToken();

			expect(errors).toEqual([
				[
					`The value "ns:local" of the "xml:id" attribute contains a colon, which is not allowed.`,
					false,
				],
			]);
		});

		it("should report content that ends after '<!' as a critical error", () => {
			/** @type {[message: string, critical: boolean][]} */
			const errors = [];
			const tokenizer = new Tokenizer(`<!`, (error, critical) =>
				errors.push([error.message, critical]),
			);

			expect(tokenizer.nextToken()).toBe(null);
			expect(errors).toEqual([[`Unexpected end of content after '<!'`, true]]);
		});
	});

	describe("Error position", () => {
		it("should report the offset of the token that has the error", () => {
			const content = `<div begin="0s">\n\t<p xml:id="ns:local">`;
			/** @type {number[]} */
			const offsets = [];
			const tokenizer = new Tokenizer(content, (error, critical, offset) => offsets.push(offset));

			tokenizer.nextToken(); // <div>
			tokenizer.nextToken(); // <p>

			expect(offsets).toEqual([content.indexOf("<p")]);
		});
	});

	describe("xml:id validation", () => {
		it("should drop an xml:id attribute whose value contains a colon", () => {
			/*
			 * NCName (the required type for xml:id values) forbids colons.
			 * @see https://www.w3.org/TR/xml-id/
			 */
			const content = `<p xml:id="ns:local" begin="0s"></p>`;
			const tokenizer = new Tokenizer(content, (error) => {});
			const token = tokenizer.nextToken();

			expect(token?.type).toBe(TokenType.START_TAG);
			expect(token?.attributes).not.toHaveProperty("xml:id");
			expect(token?.attributes).toHaveProperty("begin", "0s");
		});

		it("should accept a valid xml:id attribute value", () => {
			const content = `<p xml:id="sub-1" begin="0s"></p>`;
			const tokenizer = new Tokenizer(content, (error) => {});
			const token = tokenizer.nextToken();

			expect(token?.type).toBe(TokenType.START_TAG);
			expect(token?.attributes).toHaveProperty("xml:id", "sub-1");
			expect(token?.attributes).toHaveProperty("begin", "0s");
		});

		it("should drop xml:id and still parse subsequent attributes", () => {
			const content = `<p xml:id="bad:id" end="5s"></p>`;
			const tokenizer = new Tokenizer(content, (error) => {});
			const token = tokenizer.nextToken();

			expect(token?.type).toBe(TokenType.START_TAG);
			expect(token?.attributes).not.toHaveProperty("xml:id");
			expect(token?.attributes).toHaveProperty("end", "5s");
		});
	});
});
