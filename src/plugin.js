import * as xmlPlugin from "@prettier/plugin-xml";
import { isFlowElement, normalizeFlowTagsInSource } from "./preprocessors/flow-tag.js";
import { normalizeFormulasInSource } from "./preprocessors/formula.js";

const xml = xmlPlugin.default ?? xmlPlugin;
const baseXmlParser = xml.parsers?.xml;
const baseXmlPrinter = xml.printers?.xml;

/**
 * Redefines the preprocess function to handle <flow> and formula tags according to the plugin's custom options.
 * @param {string} text The source XML text to preprocess.
 * @param {*} opts The Prettier options object.
 * @returns {string} The preprocessed XML text.
 */
const preprocess = (text, opts) => {
    const basePreprocess = baseXmlParser.preprocess;
    let preprocessedText = typeof basePreprocess === "function" ? basePreprocess(text, opts) : text;
    if (opts?.xmlFlowSingleLine) {
        preprocessedText = normalizeFlowTagsInSource(preprocessedText);
    }
    if (opts?.xmlFormulaFormat) {
        preprocessedText = normalizeFormulasInSource(preprocessedText, opts.printWidth);
    }
    return preprocessedText;
};

/**
 * Redefines the embed function for <flow> elements to prevent the JS "flow" parser from being used.
 *
 * @prettier/plugin-xml embeds the element content using a Prettier parser that matches the tag name. For <flow> tags
 * this accidentally triggers the built-in JS "flow" parser, which adds `;` and newlines, which breaks the intended
 * single-line formatting for <flow> tags.
 *
 * @param {*} path The AST path for the current node. Should be an element node representing a <flow> tag.
 * @param {*} opts The Prettier options object.
 * @returns The embedded content for the <flow> element, or null to prevent the default embedding.
 */
const embed = (path, opts) => {
    return opts?.xmlFlowSingleLine && isFlowElement(path.getValue()) ? null : baseXmlPrinter.embed?.(path, opts);
};

/** Exports the languages supported by the plugin, extending the default @prettier/plugin-xml languages. */
export const languages = xml.languages;

/** Extends the default @prettier/plugin-xml options with the plugin's custom XML options. */
export const options = {
    ...xml.options,
    xmlFlowSingleLine: {
        type: "boolean",
        category: "XML",
        default: true,
        description: "Format <flow>...</flow> as a single line and drop trailing ';'. (Project-specific)",
    },
    xmlFormulaFormat: {
        type: "boolean",
        category: "XML",
        default: false,
        description: "Canonically format Salesforce formula tags (AND/OR expansion). (Project-specific)",
    },
};

/** Extends the default @prettier/plugin-xml options with the plugin's custom XML options. */
export const defaultOptions = {
    ...xml.defaultOptions,
    xmlFlowSingleLine: true,
    xmlFormulaFormat: false,
};

/** Redefines the XML parser to use the custom preprocess function for handling <flow> and formula tags. */
export const parsers = {
    xml: { ...baseXmlParser, astFormat: "xml-salesforce", preprocess },
};

/** Redefines the XML printer to use the custom embed function for handling <flow> elements. */
export const printers = {
    "xml-salesforce": { ...baseXmlPrinter, embed },
};
