// Project-specific handling for Salesforce <flow> tags in XML metadata.
// In SF metadata <flow> contains a short plain-text value (e.g. a flow name) with no nested XML,
// so it should be rendered on a single line without a trailing ';'.

export const isFlowElement = (node) => {
    return node?.name === "element" && typeof node.Name === "string" && node.Name.toLowerCase() === "flow";
};

/**
 * Collapses every <flow>...</flow> tag onto a single line and drops a trailing ';'.
 * Runs on the raw source BEFORE parsing/printing, so it never affects other tags.
 * @param {string} sourceText The full XML metadata source.
 * @returns {string} The source with <flow> tags normalized.
 */
export const normalizeFlowTagsInSource = (sourceText) => {
    return sourceText.replaceAll(/<flow>\s*([^<]*?)\s*<\/flow>/g, (_, inner) => {
        const cleaned = String(inner)
            .replaceAll(/\s+|;\s*$/g, " ")
            .trim();
        return `<flow>${cleaned}</flow>`;
    });
};
