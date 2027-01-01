import { Token } from "./Token.js";

interface KnownAttributesNames extends Record<string, string> {
	"xml:id": string;
	"xml:space": "preserve" | "default";
}

/**
 * @see https://www.w3.org/TR/xml/#sec-common-syn
 */

const NAME_START_CHAR_REGEX =
	/:|_|[A-Za-z]|[\u00C0-\u00D6]|[\u00D8-\u00F6]|[\u00F8-\u02FF]|[\u0370-\u037D]|[\u037F-\u1FFF]|[\u200C-\u200D]|[\u2070-\u218F]|[\u2C00-\u2FEF]|[\u3001-\uD7FF]|[\uF900-\uFDCF]|[\uFDF0-\uFFFD]|\u{10000}-\u{EFFFF}/u;

const NAME_CHAR_REGEX = new RegExp(
	`${NAME_START_CHAR_REGEX.source}|-|\\.|[0-9\\xB7\\u0300-\\u036F\\u203F-\\u2040]`,
);
const NAME_REGEX = new RegExp(`${NAME_START_CHAR_REGEX.source}(${NAME_CHAR_REGEX.source})*`);

interface PeekEvaluator<Search extends string> {
	/**
	 * Returns the number of characters consumed on a successful match.
	 * 0 if no match was found and therefore no characters were consumed.
	 */
	check(chars: Search): number;
	skipWhitespaces?: boolean;
	readonly requestedCharacters: number;
}

function createEvaluator<Search extends string>(
	evaluationFn: (chars: string) => number,
	charsAmount: number,
	skipWhitespaces = true,
): PeekEvaluator<Search> {
	return {
		check: evaluationFn,
		requestedCharacters: charsAmount,
		skipWhitespaces,
	};
}

function createCheckForString<Search extends string>(
	evalString: Search,
	skipWhitespaces = true,
): PeekEvaluator<Search> {
	return createEvaluator(
		function check(chars: string) {
			return chars === evalString ? evalString.length : 0;
		},
		evalString.length,
		skipWhitespaces,
	);
}

const XML_PREDEFINED_ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	apos: "'",
	quot: '"',
};

function resolveXmlEntity(name: string): string | null {
	if (name.startsWith("#x") || name.startsWith("#X")) {
		const codePoint = parseInt(name.slice(2), 16);

		// `fromCodePoint` throws a RangeError if the code point is invalid.
		if (Number.isNaN(codePoint) || codePoint > 0x10ffff) {
			return null;
		}

		return String.fromCodePoint(codePoint);
	}

	if (name.startsWith("#")) {
		const codePoint = parseInt(name.slice(1), 10);

		// `fromCodePoint` throws a RangeError if the code point is invalid.
		if (Number.isNaN(codePoint) || codePoint > 0x10ffff) {
			return null;
		}

		return String.fromCodePoint(codePoint);
	}

	return XML_PREDEFINED_ENTITIES[name] ?? null;
}

function createEntityReferenceChecker() {
	/*
	 * "&quot;" is the longest named entity (5 chars after "&").
	 * Numeric refs can reach up to "#x10FFFF;" (9 chars after "&").
	 */
	const MAX_LENGTH = 9;

	return createEvaluator(
		function check(chars: string) {
			let entityNameSize = 0;

			while (entityNameSize < chars.length && chars[entityNameSize] !== ";") {
				const currentChar = chars[entityNameSize];

				if (Tokenizer.isWhitespace(currentChar) || Tokenizer.isNewLine(currentChar)) {
					return 0;
				}

				entityNameSize++;
			}

			/* If we exhausted the window (so the document terminated), there might be no terminator (";") */
			if (entityNameSize === chars.length) {
				return 0;
			}

			const resolved = resolveXmlEntity(chars.slice(0, entityNameSize));

			if (resolved === null) {
				return 0;
			}

			return entityNameSize + 1;
		},
		MAX_LENGTH,
		false,
	);
}

const PI_BEGIN_CHECKER = createCheckForString("?");
const PI_END_CHECKER = createCheckForString("?>");
const COMMENT_BEGIN_CHECKER = createCheckForString("!--");
const COMMENT_END_CHECKER = createCheckForString("-->");
const CDATA_BEGIN_CHECKER = createCheckForString("![CDATA[");
const CDATA_END_CHECKER = createCheckForString("]]>");
const VE_BEGIN_CHECKER = createCheckForString("!");
const START_TAG_CHECKER = createCheckForString("<", false);
const END_TAG_CHECKER = createCheckForString("/");
const CLOSE_TAG_CHECKER = createCheckForString(">");
const EMPTY_TAG_CHECKER = createCheckForString("/>");
const ATTRIBUTE_SEPARATOR_CHECKER = createCheckForString("=");
const QUOTATION_MARK_CHECKER = createEvaluator(isQuotationMark, 1);
const ENTITY_REFERENCE_CHECKER = createEntityReferenceChecker();

function isQuotationMark(character: string): number {
	return /* " */ Number(character === "\u0022");

	// Unsupported by XML
	/* “ */ /* character === "\u201C" ||*/
	/* ” */ /* character === "\u201D" ||*/
	/* „ */ /* character === "\u201E" ||*/
	/* ‟ */ /* character === "\u201F"*/
}

function createTextSlidingWindow(content: string, startingIndex: number) {
	let cursor: number = startingIndex;
	let line: number = 1;
	let column: number = 1;

	return {
		content,
		get char(): string {
			return content[cursor]!;
		},
		get nextChar(): string | undefined {
			return content[cursor + 1];
		},
		get cursor() {
			return cursor;
		},
		get line() {
			return line;
		},
		get column() {
			return column;
		},
		/**
		 * Looks at the next N characters, according to the
		 * function specification and jumps to the last
		 * character of check, if a match happened.
		 *
		 * @returns
		 */
		peekAdvance({
			check,
			requestedCharacters,
			skipWhitespaces = true,
		}: PeekEvaluator<string>): boolean {
			const amountOfWhitespacesNextCurrentChar = skipWhitespaces
				? Math.max(0, getAmountOfWhitespacesNext(content, cursor))
				: 0;

			const nextCharIndexNoSpaces = cursor + amountOfWhitespacesNextCurrentChar;
			const evaluation = check(
				content.substring(
					nextCharIndexNoSpaces + 1,
					nextCharIndexNoSpaces + 1 + requestedCharacters,
				),
			);

			if (!evaluation) {
				return false;
			}

			/* evaluation is the number of characters consumed by check */
			const newCursor = evaluation + nextCharIndexNoSpaces;

			for (let i = cursor; i < newCursor; i++) {
				if (Tokenizer.isNewLine(content[i])) {
					line++;
					column = 1;
				} else {
					column++;
				}
			}

			cursor = newCursor;

			return true;
		},
		advance() {
			if (Tokenizer.isNewLine(this.char)) {
				line++;
				column = 1;
			} else {
				column++;
			}

			cursor++;
		},
	};
}

enum TokenizerState {
	/** Starting point... */
	UNKNOWN_CONTENT,

	/**
	 * All the contents, to be valid, must start with "<".
	 * Some requires just "<", others requires a difference precise sequence.
	 */
	START_TAG /** \<[a-zA-Z]\s+ */,

	/** All the other contents after the tag name */
	START_TAG_ANNOTATION,

	/** The begin of a specific attribute property name, before the "=" */
	ATTRIBUTE_START,

	/** The begin of a specific attribute value, after the "=" and '"' */
	ATTRIBUTE_VALUE,
	DATA,
	END_TAG,

	/**
	 * Parsed but useless and therefore ignored
	 * for subtitles purposes
	 */

	PROCESSING_INSTRUCTION /** <? ?>*/,

	START_CDATA /** <!CDATA[ */,
	END_CDATA /** ]]> */,

	START_COMMENT /** <!-- */,
	END_COMMENT /** --> */,

	START_VALIDATION_ENTITY /** <!ENTITY / <!ATTR */,
	END_VALIDATION_ENTITY /** > */,
}

export class Tokenizer {
	private onParseError: (error: Error, critical: boolean, offset: number) => void;
	private sourceWindow: ReturnType<typeof createTextSlidingWindow>;
	private lastTagName: string = "";
	private column = 0;
	private line = 1;
	private offset = 0;
	private xmlSpaceStack: ("default" | "preserve")[] = ["default"];

	public constructor(
		rawContent: string,
		onParseError: (error: Error, critical: boolean, offset: number) => void,
	) {
		this.sourceWindow = createTextSlidingWindow(rawContent, 0);
		this.onParseError = onParseError;
	}

	public static isWhitespace(character: string | undefined) {
		return character === "\x20" || character === "\x09" || character === "\x0C";
	}

	public static isNewLine(character: string | undefined) {
		return character === "\x0A";
	}

	public nextToken(): Token | null {
		if (this.sourceWindow.cursor >= this.sourceWindow.content.length) {
			return null;
		}

		let state: TokenizerState = TokenizerState.UNKNOWN_CONTENT;
		let result = "";

		let attributes: KnownAttributesNames = {} as KnownAttributesNames;
		let currentAttributeName = "";
		let currentAttributeValueDelimiter = "";

		this.line = this.sourceWindow.line;
		this.column = this.sourceWindow.column;
		this.offset = this.sourceWindow.cursor;

		while (this.sourceWindow.cursor <= this.sourceWindow.content.length) {
			const { char, cursor: characterCursor } = this.sourceWindow;

			switch (state) {
				case TokenizerState.UNKNOWN_CONTENT: {
					if (char === ">") {
						/**
						 * We emitted a start token for an
						 * empty tag, so we must match its end.
						 */
						this.sourceWindow.advance();
						return Token.EndTag(this.lastTagName, this.line, this.column, this.offset);
					}

					this.lastTagName = "";

					if (char !== "<") {
						if (Tokenizer.isWhitespace(char) || Tokenizer.isNewLine(char)) {
							if (this.xmlSpaceStack[this.xmlSpaceStack.length - 1] === "preserve") {
								result += char;
							}

							this.sourceWindow.advance();
							break;
						}

						state = TokenizerState.DATA;
						break;
					}

					this.line = this.sourceWindow.line;
					this.column = this.sourceWindow.column;
					this.offset = this.sourceWindow.cursor;

					if (this.sourceWindow.peekAdvance(PI_BEGIN_CHECKER)) {
						state = TokenizerState.PROCESSING_INSTRUCTION;

						this.sourceWindow.advance();
						break;
					}

					if (this.sourceWindow.peekAdvance(COMMENT_BEGIN_CHECKER)) {
						state = TokenizerState.START_COMMENT;

						this.sourceWindow.advance();
						break;
					}

					if (this.sourceWindow.peekAdvance(CDATA_BEGIN_CHECKER)) {
						state = TokenizerState.START_CDATA;

						this.sourceWindow.advance();
						break;
					}

					if (this.sourceWindow.peekAdvance(VE_BEGIN_CHECKER)) {
						const { nextChar } = this.sourceWindow;

						if (!nextChar) {
							this.onParseError(
								new Error("Unexpected end of content after '<!'"),
								true,
								this.offset,
							);
							return null;
						}

						const codePoint = nextChar.charCodeAt(0);
						const isUppercaseCharacter = codePoint >= 65 && codePoint <= 90;

						this.sourceWindow.advance();

						if (isValidName(nextChar) && isUppercaseCharacter) {
							state = TokenizerState.START_VALIDATION_ENTITY;
							break;
						}
					}

					if (this.sourceWindow.peekAdvance(END_TAG_CHECKER)) {
						// Discarding whitespaces
						result = "";

						state = TokenizerState.END_TAG;

						this.sourceWindow.advance();
						break;
					}

					if (isValidName(this.sourceWindow.nextChar)) {
						// Discarding whitespaces
						result = "";

						state = TokenizerState.START_TAG;

						/**
						 * Adding what's currently being inherited.
						 */
						this.xmlSpaceStack.push(this.xmlSpaceStack[this.xmlSpaceStack.length - 1]!);

						this.sourceWindow.advance();
						break;
					}

					this.sourceWindow.advance();
					break;
				}

				case TokenizerState.START_VALIDATION_ENTITY: {
					/**
					 * We don't really care right now to
					 * do something with CDATA but
					 * collecting data and checking if we
					 * reached the end of this block.
					 */

					result += char;

					if (this.sourceWindow.peekAdvance(CLOSE_TAG_CHECKER)) {
						state = TokenizerState.END_VALIDATION_ENTITY;
					}

					this.sourceWindow.advance();
					break;
				}

				case TokenizerState.END_VALIDATION_ENTITY: {
					this.sourceWindow.advance();
					return Token.ValidationEntity(result, this.line, this.column, this.offset);
				}

				case TokenizerState.PROCESSING_INSTRUCTION: {
					/**
					 * We don't really care right now to
					 * do something with PROCESSING INSTRUCTIONS
					 * but collecting data and checking
					 * if we reached the end of this
					 * block.
					 */

					result += char;

					if (this.sourceWindow.peekAdvance(PI_END_CHECKER)) {
						this.sourceWindow.advance();
						return Token.ProcessingInstruction(result, this.line, this.column, this.offset);
					}

					this.sourceWindow.advance();
					break;
				}

				case TokenizerState.START_COMMENT: {
					/**
					 * We don't really care right now to
					 * do something with COMMENTS but
					 * collecting data and checking if we
					 * reached the end of this block.
					 */

					result += char;

					if (this.sourceWindow.peekAdvance(COMMENT_END_CHECKER)) {
						state = TokenizerState.END_COMMENT;
					}

					this.sourceWindow.advance();

					break;
				}

				case TokenizerState.END_COMMENT: {
					this.sourceWindow.advance();
					return Token.Comment(result, this.line, this.column, this.offset);
				}

				case TokenizerState.START_CDATA: {
					/**
					 * We don't really care right now to
					 * do something with CDATA but
					 * collecting data and checking if we
					 * reached the end of this block.
					 */

					result += char;

					if (this.sourceWindow.peekAdvance(CDATA_END_CHECKER)) {
						state = TokenizerState.END_CDATA;
					}

					this.sourceWindow.advance();
					break;
				}

				case TokenizerState.END_CDATA: {
					this.sourceWindow.advance();
					return Token.CData(result, this.line, this.column, this.offset);
				}

				case TokenizerState.START_TAG: {
					if (this.sourceWindow.peekAdvance(EMPTY_TAG_CHECKER)) {
						this.lastTagName = result + char;

						/**
						 * No need to advance, we need to recognize ">" to emit
						 * an end tag.
						 */
						return Token.StartTag(
							this.lastTagName,
							attributes,
							this.line,
							this.column,
							this.offset,
						);
					}

					if (this.sourceWindow.peekAdvance(CLOSE_TAG_CHECKER)) {
						this.lastTagName = result + char;

						this.sourceWindow.advance();
						return Token.StartTag(
							this.lastTagName,
							attributes,
							this.line,
							this.column,
							this.offset,
						);
					}

					if (Tokenizer.isNewLine(char)) {
						this.lastTagName = result;
						result = "";
						state = TokenizerState.START_TAG_ANNOTATION;
						this.sourceWindow.advance();
						break;
					}

					if (Tokenizer.isWhitespace(char)) {
						this.lastTagName = result;
						result = "";
						state = TokenizerState.START_TAG_ANNOTATION;

						this.sourceWindow.advance();
						break;
					}

					result += char;

					this.sourceWindow.advance();
					break;
				}

				case TokenizerState.END_TAG: {
					result += char;

					if (
						this.sourceWindow.peekAdvance(CLOSE_TAG_CHECKER) ||
						this.sourceWindow.cursor === this.sourceWindow.content.length
					) {
						this.lastTagName = result;

						this.xmlSpaceStack.pop();
						this.sourceWindow.advance();
						return Token.EndTag(this.lastTagName, this.line, this.column, this.offset);
					}

					this.sourceWindow.advance();
					break;
				}

				case TokenizerState.DATA: {
					if (char === "&" && this.sourceWindow.peekAdvance(ENTITY_REFERENCE_CHECKER)) {
						const entityStartingIndex = characterCursor + 1;
						// Cursor got increased to ";", so we can use it as the last index of slice to omit it
						const entityLastIndex = this.sourceWindow.cursor;

						result += resolveXmlEntity(
							this.sourceWindow.content.slice(entityStartingIndex, entityLastIndex),
						);
					} else {
						result += char;
					}

					this.line = this.sourceWindow.line;
					this.column = this.sourceWindow.column;
					this.offset = this.sourceWindow.cursor;

					if (this.sourceWindow.peekAdvance(START_TAG_CHECKER)) {
						const contentString =
							this.xmlSpaceStack[this.xmlSpaceStack.length - 1] === "preserve"
								? result
								: result.trim();

						return Token.String(contentString, this.line, this.column, this.offset);
					}

					this.sourceWindow.advance();
					break;
				}

				case TokenizerState.START_TAG_ANNOTATION: {
					if (this.sourceWindow.peekAdvance(EMPTY_TAG_CHECKER)) {
						/**
						 * No need to advance, we need to recognize ">" to emit
						 * an end tag.
						 */
						return Token.StartTag(
							this.lastTagName,
							attributes,
							this.line,
							this.column,
							this.offset,
						);
					}

					if (this.sourceWindow.peekAdvance(CLOSE_TAG_CHECKER)) {
						if (result.length) {
							// Resetting any dangling attribute
							attributes[result] = "";
						}

						this.sourceWindow.advance();
						return Token.StartTag(
							this.lastTagName,
							attributes,
							this.line,
							this.column,
							this.offset,
						);
					}

					if (isValidName(char)) {
						state = TokenizerState.ATTRIBUTE_START;
						result += char;
					}

					this.sourceWindow.advance();
					break;
				}

				case TokenizerState.ATTRIBUTE_START: {
					if (this.sourceWindow.peekAdvance(ATTRIBUTE_SEPARATOR_CHECKER)) {
						state = TokenizerState.ATTRIBUTE_VALUE;

						if (!Tokenizer.isWhitespace(char) && !Tokenizer.isNewLine(char)) {
							result += char;
						}

						currentAttributeName = result;
						result = "";

						break;
					}

					if (Tokenizer.isWhitespace(char) || Tokenizer.isNewLine(char)) {
						state = TokenizerState.START_TAG_ANNOTATION;

						// Resetting any dangling attribute. We are going back to the annotation state
						attributes[result] = "";
						result = "";

						this.sourceWindow.advance();
						break;
					}

					if (this.sourceWindow.peekAdvance(EMPTY_TAG_CHECKER)) {
						// Resetting any dangling attribute
						attributes[result] = "";

						/**
						 * No need to advance, we need to recognize ">" to emit
						 * an end tag.
						 */
						return Token.StartTag(
							this.lastTagName,
							attributes,
							this.line,
							this.column,
							this.offset,
						);
					}

					if (this.sourceWindow.peekAdvance(CLOSE_TAG_CHECKER)) {
						// Resetting any dangling attribute
						attributes[result] = "";

						this.sourceWindow.advance();
						return Token.StartTag(
							this.lastTagName,
							attributes,
							this.line,
							this.column,
							this.offset,
						);
					}

					/**
					 * @TODO might want to check in the end if whole attribute name is actually valid
					 */

					if (isValidName(char)) {
						result += char;
					}

					this.sourceWindow.advance();
					break;
				}

				case TokenizerState.ATTRIBUTE_VALUE: {
					if (this.sourceWindow.peekAdvance(EMPTY_TAG_CHECKER)) {
						attributes[currentAttributeName] = result;

						/**
						 * No need to advance, we need to recognize ">" to emit
						 * an end tag.
						 */
						return Token.StartTag(
							this.lastTagName,
							attributes,
							this.line,
							this.column,
							this.offset,
						);
					}

					if (this.sourceWindow.peekAdvance(CLOSE_TAG_CHECKER)) {
						if (currentAttributeValueDelimiter) {
							this.onParseError(
								new Error(
									`Attribute "${currentAttributeName}" value is not properly closed with "${currentAttributeValueDelimiter}".`,
								),
								false,
								this.offset,
							);
						}

						attributes[currentAttributeName] = result;

						this.sourceWindow.advance();
						return Token.StartTag(
							this.lastTagName,
							attributes,
							this.line,
							this.column,
							this.offset,
						);
					}

					if (isQuotationMark(char) || this.sourceWindow.peekAdvance(QUOTATION_MARK_CHECKER)) {
						if (!result.length && !currentAttributeValueDelimiter) {
							currentAttributeValueDelimiter = this.sourceWindow.char;

							this.sourceWindow.advance();
							break;
						}

						if (this.sourceWindow.char === currentAttributeValueDelimiter) {
							/**
							 * If this happens, the char got updated through peek
							 */
							state = TokenizerState.START_TAG_ANNOTATION;

							const fullAttributeValue = result + char;

							if (
								currentAttributeName === "xml:space" &&
								["preserve", "default"].includes(fullAttributeValue as "preserve" | "default")
							) {
								this.xmlSpaceStack[this.xmlSpaceStack.length - 1] = fullAttributeValue as
									| "preserve"
									| "default";
							}

							if (currentAttributeName === "xml:id") {
								if (fullAttributeValue.includes(":")) {
									this.onParseError(
										new Error(
											`The value "${fullAttributeValue}" of the "xml:id" attribute contains a colon, which is not allowed.`,
										),
										false,
										this.offset,
									);

									result = "";
									currentAttributeValueDelimiter = "";
									currentAttributeName = "";
									continue;
								}
							}

							attributes[currentAttributeName] = result + char;
							result = "";
							currentAttributeValueDelimiter = "";
							currentAttributeName = "";

							/**
							 * No need to advance. We completed the attribute
							 * but if the next character is a closing tag,
							 * we are going to fuck ourselves. Instead, it
							 * can be START_TAG_ANNOTATION to say what should
							 * we do, as we could have as many whitespaces
							 * as we want after quotes.
							 */

							break;
						}

						/**
						 * @TODO should we throw an error in this case?
						 */

						this.sourceWindow.advance();
						break;
					}

					if (char === "&" && this.sourceWindow.peekAdvance(ENTITY_REFERENCE_CHECKER)) {
						const entityStartingIndex = characterCursor + 1;
						// Cursor got increased to ";", so we can use it as the last index of slice to omit it
						const entityLastIndex = this.sourceWindow.cursor;

						result += resolveXmlEntity(
							this.sourceWindow.content.slice(entityStartingIndex, entityLastIndex),
						);

						this.sourceWindow.advance();
						break;
					}

					result += Tokenizer.isNewLine(char) ? "\x20" : char;

					this.sourceWindow.advance();
					break;
				}
			}
		}

		return null;
	}
}

// function isValidNameStartChar(content: string): boolean {
// 	return NAME_START_CHAR_REGEX.test(content);
// }

// function isValidNameChar(content: string): boolean {
// 	return NAME_CHAR_REGEX.test(content);
// }

function isValidName(content: string | undefined): boolean {
	if (!content) {
		return false;
	}

	return NAME_REGEX.test(content);
}

function getAmountOfWhitespacesNext(content: string, cursor: number): number {
	let updatedCursor = cursor + 1;

	while (
		(Tokenizer.isWhitespace(content[updatedCursor]) ||
			Tokenizer.isNewLine(content[updatedCursor])) &&
		updatedCursor++
	) {}

	return updatedCursor - cursor - 1;
}
