/**
 * @file Canonical formatter for Salesforce formula expressions used inside XML metadata
 * (<errorConditionFormula>, <filterFormula>, <formula>, <validationFormula>, <defaultValue>, <expression>).
 *
 * Style rules (project convention):
 *   - AND(...) / OR(...) are ALWAYS expanded: one argument per line, one indent level deep.
 *   - Infix boolean operators && / || are converted to AND() / OR().
 *   - The concat operator & is left untouched (NOT rewritten to +); long & / +
 *     chains wrap one operand per line when they exceed printWidth.
 *   - Other function calls stay on a single line unless they exceed printWidth.
 *   - Entities are unescaped to their literal characters, EXCEPT the structurally
 *     significant &lt; &gt; &amp; which stay escaped.
 */

/**
 * @typedef {object} FormatOptions Prettier options that affect formula layout.
 * @property {number} [printWidth] Maximum line width (default 120).
 * @property {number} [tabWidth] Spaces per indentation level (default 4).
 * @property {boolean} [useTabs] Indent with tabs instead of spaces (default false).
 */

/**
 * @typedef {object} Token
 * @property {"ident" | "number" | "string" | "op" | "lparen" | "rparen" | "comma"} type
 * @property {string} [value] Source text of the token (absent for punctuation).
 */

/**
 * @typedef {object} FormulaNode AST node produced by the parser and rewritten by the transform.
 * @property {"Call" | "Binary" | "Unary" | "Group" | "Ident" | "Number" | "String"} type
 * @property {string} [name] Function name (Call).
 * @property {FormulaNode[]} [args] Call arguments (Call).
 * @property {boolean} [fromOperator] True when a Call was produced from && / || (Call).
 * @property {string} [op] Operator (Binary, Unary).
 * @property {FormulaNode} [left] Left operand (Binary).
 * @property {FormulaNode} [right] Right operand (Binary).
 * @property {FormulaNode} [operand] Operand (Unary).
 * @property {FormulaNode} [expr] Wrapped expression (Group).
 * @property {string} [value] Literal text (Ident, Number, String).
 */

/** XML tags whose content is a Salesforce formula. */
const FORMULA_TAGS = [
    "errorConditionFormula",
    "filterFormula",
    "formula",
    "validationFormula",
    "defaultValue",
    "expression",
];

/**
 * Tags that only sometimes hold a formula. <defaultValue> and <expression> are also used for
 * plain literals (e.g. checkbox "true"), flow references and elements with nested tags, so they
 * are only treated as a formula when they contain a function call.
 */
const CONDITIONAL_FORMULA_TAGS = new Set(["defaultValue", "expression"]);

/**
 * Flow tags. Flows are versioned, so any difference from what Salesforce returns on retrieve creates
 * a new flow version per deploy. Salesforce trims the whitespace right inside the tag, so these tags
 * get no wrapping line breaks.
 */
const FLOW_FORMULA_TAGS = new Set(["expression", "filterFormula"]);

/** Formulas longer than this after formatting get no added layout (see normalizeFormulasInSource). */
const MAX_FORMATTED_LENGTH = 2000;

/** Fallback for Prettier's printWidth. */
const DEFAULT_PRINT_WIDTH = 120;

/** Fallback for Prettier's tabWidth. */
const DEFAULT_TAB_WIDTH = 4;

//#region Options
/**
 * Fills in defaults for every formatting option.
 * @param {FormatOptions} [options] Possibly partial Prettier options.
 * @returns {Required<FormatOptions>} Fully resolved options.
 */
const resolveOptions = ({ printWidth, tabWidth, useTabs } = {}) => ({
    printWidth: printWidth > 0 ? printWidth : DEFAULT_PRINT_WIDTH,
    tabWidth: tabWidth > 0 ? tabWidth : DEFAULT_TAB_WIDTH,
    useTabs: Boolean(useTabs),
});

/**
 * Measures the visual width of leading whitespace, counting each tab as tabWidth columns.
 * @param {string} whitespace Spaces and/or tabs.
 * @param {number} tabWidth Columns per tab.
 * @returns {number} Width in columns.
 */
const visualWidth = (whitespace, tabWidth) => {
    return [...whitespace].reduce((width, char) => width + (char === "\t" ? tabWidth : 1), 0);
};
//#endregion

//#region Entities
/**
 * Decodes the XML entities (&lt; &gt; &amp; &quot; &apos; and numeric references) to literal characters.
 * @param {string} text Raw XML text content.
 * @returns {string} Text with entities unescaped.
 */
const decodeEntities = (text) => {
    return text.replaceAll(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (match, entity) => {
        switch (entity) {
            case "lt":
                return "<";
            case "gt":
                return ">";
            case "amp":
                return "&";
            case "quot":
                return '"';
            case "apos":
                return "'";
            default: {
                const codePoint =
                    entity[1] === "x" || entity[1] === "X"
                        ? Number.parseInt(entity.slice(2), 16)
                        : Number.parseInt(entity.slice(1), 10);
                return Number.isNaN(codePoint) ? match : String.fromCodePoint(codePoint);
            }
        }
    });
};

/**
 * Re-escapes only the characters that must remain entities in XML text content.
 * @param {string} text Decoded formula text.
 * @returns {string} Text safe to place between XML tags.
 */
const encodeForXml = (text) => {
    return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
};
//#endregion

//#region Tokenizer
const TWO_CHAR_OPERATORS = new Set(["&&", "||", "<=", ">=", "<>", "!=", "=="]);
const SINGLE_CHAR_OPERATORS = new Set(["=", "<", ">", "+", "-", "*", "/", "^", "&", "!"]);

/**
 * Splits a formula into tokens.
 * @param {string} input Decoded formula text.
 * @returns {Token[]} The token stream.
 * @throws {Error} On an unterminated merge field or an unexpected character.
 */
const tokenize = (input) => {
    const tokens = [];
    let index = 0;

    while (index < input.length) {
        const char = input[index];

        if (/\s/.test(char)) {
            index++;
            continue;
        }

        if (char === "'" || char === '"') {
            const quote = char;
            let value = quote;
            let cursor = index + 1;
            while (cursor < input.length) {
                if (input[cursor] === "\\" && cursor + 1 < input.length) {
                    value += input[cursor] + input[cursor + 1];
                    cursor += 2;
                    continue;
                }
                value += input[cursor];
                if (input[cursor] === quote) {
                    cursor++;
                    break;
                }
                cursor++;
            }
            tokens.push({ type: "string", value });
            index = cursor;
            continue;
        }

        // Flow merge field reference, e.g. {!$Record.BillingCity}: kept verbatim as a single identifier.
        if (char === "{" && input[index + 1] === "!") {
            const end = input.indexOf("}", index);
            if (end === -1) {
                throw new Error(`Unterminated merge field at position ${index}`);
            }
            tokens.push({ type: "ident", value: input.slice(index, end + 1) });
            index = end + 1;
            continue;
        }

        if (/[0-9]/.test(char) || (char === "." && /[0-9]/.test(input[index + 1] ?? ""))) {
            let value = "";
            while (index < input.length && /[0-9.]/.test(input[index])) {
                value += input[index];
                index++;
            }
            tokens.push({ type: "number", value });
            continue;
        }

        if (/[A-Za-z_$]/.test(char)) {
            let value = "";
            while (index < input.length && /[\w$.:]/.test(input[index])) {
                value += input[index];
                index++;
            }
            tokens.push({ type: "ident", value });
            continue;
        }

        const twoChar = input.slice(index, index + 2);
        if (TWO_CHAR_OPERATORS.has(twoChar)) {
            tokens.push({ type: "op", value: twoChar });
            index += 2;
            continue;
        }

        if (char === "(") {
            tokens.push({ type: "lparen" });
            index++;
            continue;
        }
        if (char === ")") {
            tokens.push({ type: "rparen" });
            index++;
            continue;
        }
        if (char === ",") {
            tokens.push({ type: "comma" });
            index++;
            continue;
        }
        if (SINGLE_CHAR_OPERATORS.has(char)) {
            tokens.push({ type: "op", value: char });
            index++;
            continue;
        }

        throw new Error(`Unexpected character '${char}' at position ${index}`);
    }

    return tokens;
};
//#endregion

//#region Parser
const PRECEDENCE = {
    "||": 1,
    "&&": 2,
    "=": 3,
    "==": 3,
    "<>": 3,
    "!=": 3,
    "<": 3,
    ">": 3,
    "<=": 3,
    ">=": 3,
    "&": 4,
    "+": 5,
    "-": 5,
    "*": 6,
    "/": 6,
    "^": 7,
};
const RIGHT_ASSOCIATIVE = new Set(["^"]);

/**
 * Parses a token stream into an AST using precedence climbing.
 * @param {Token[]} tokens Tokens from {@link tokenize}.
 * @returns {FormulaNode} Root of the AST.
 * @throws {Error} On unexpected or trailing tokens.
 */
const parse = (tokens) => {
    let position = 0;
    const peek = () => tokens[position];
    const next = () => tokens[position++];
    const expect = (type) => {
        const token = next();
        if (!token || token.type !== type) {
            throw new Error(`Expected ${type}`);
        }
        return token;
    };

    const parseExpression = (minPrecedence) => {
        let left = parseUnary();
        while (true) {
            const token = peek();
            if (!token || token.type !== "op" || !(token.value in PRECEDENCE)) {
                break;
            }
            const precedence = PRECEDENCE[token.value];
            if (precedence < minPrecedence) {
                break;
            }
            next();
            const nextMinPrecedence = RIGHT_ASSOCIATIVE.has(token.value) ? precedence : precedence + 1;
            const right = parseExpression(nextMinPrecedence);
            left = { type: "Binary", op: token.value, left, right };
        }
        return left;
    };

    const parseUnary = () => {
        const token = peek();
        if (token && token.type === "op" && (token.value === "-" || token.value === "!" || token.value === "+")) {
            next();
            return { type: "Unary", op: token.value, operand: parseUnary() };
        }
        return parsePrimary();
    };

    const parsePrimary = () => {
        const token = peek();
        if (!token) {
            throw new Error("Unexpected end of formula");
        }
        if (token.type === "lparen") {
            next();
            const expr = parseExpression(0);
            expect("rparen");
            return { type: "Group", expr };
        }
        if (token.type === "number") {
            next();
            return { type: "Number", value: token.value };
        }
        if (token.type === "string") {
            next();
            return { type: "String", value: token.value };
        }
        if (token.type === "ident") {
            next();
            if (peek() && peek().type === "lparen") {
                next();
                const args = [];
                if (peek() && peek().type !== "rparen") {
                    args.push(parseExpression(0));
                    while (peek() && peek().type === "comma") {
                        next();
                        args.push(parseExpression(0));
                    }
                }
                expect("rparen");
                return { type: "Call", name: token.value, args };
            }
            return { type: "Ident", value: token.value };
        }
        throw new Error(`Unexpected token ${JSON.stringify(token)}`);
    };

    const ast = parseExpression(0);
    if (position !== tokens.length) {
        throw new Error("Unexpected trailing tokens");
    }
    return ast;
};
//#endregion

//#region Transform (&& -> AND, || -> OR)
const ATOMIC_TYPES = new Set(["Call", "Ident", "Number", "String"]);

/**
 * Appends a node to `out`, merging the arguments of an operator-derived AND/OR with the same name.
 * @param {FormulaNode} node Operand of an && / || chain.
 * @param {string} name "AND" or "OR".
 * @param {FormulaNode[]} out Accumulator for the flattened arguments.
 */
const flattenBoolean = (node, name, out) => {
    if (node.type === "Call" && node.fromOperator && node.name === name) {
        out.push(...node.args);
    } else {
        out.push(node);
    }
};

// Used only by the disabled structural-IF simplification below; re-enable together.
// const isBooleanLiteral = (node, value) => node.type === "Ident" && node.value === value;

/** Bare identifiers that are language constants and get normalized to upper case. */
const UPPERCASE_CONSTANTS = new Set(["TRUE", "FALSE", "NULL"]);

/**
 * Rewrites the AST to the project's canonical form: && / || become AND() / OR(), ! becomes NOT(),
 * <> becomes !=, function names and TRUE/FALSE/NULL are upper-cased, redundant parentheses are dropped.
 * @param {FormulaNode} node AST node from {@link parse}.
 * @returns {FormulaNode} The rewritten node.
 */
const transform = (node) => {
    switch (node.type) {
        case "Binary": {
            const left = transform(node.left);
            const right = transform(node.right);
            if (node.op === "&&" || node.op === "||") {
                const name = node.op === "&&" ? "AND" : "OR";
                const args = [];
                flattenBoolean(left, name, args);
                flattenBoolean(right, name, args);
                return { type: "Call", name, args, fromOperator: true };
            }
            // Normalize operators to the project's preferred spelling.
            // The concat operator & is kept as-is: rewriting it to + would change
            // null handling for formulas with formulaTreatBlanksAs = BlankAsBlank.
            const op = node.op === "<>" ? "!=" : node.op;
            return { type: "Binary", op, left, right };
        }
        case "Unary": {
            const operand = transform(node.operand);
            // Logical negation ! becomes the NOT() function.
            if (node.op === "!") {
                return { type: "Call", name: "NOT", args: [operand] };
            }
            return { type: "Unary", op: node.op, operand };
        }
        case "Group": {
            let expr = transform(node.expr);
            // Collapse redundant nested parentheses: ((X)) -> (X), (((X))) -> (X).
            while (expr.type === "Group") {
                expr = expr.expr;
            }
            // Parentheses around an atomic node are redundant once operators are calls.
            return ATOMIC_TYPES.has(expr.type) ? expr : { type: "Group", expr };
        }
        case "Call": {
            const args = node.args.map(transform);
            const name = node.name.toUpperCase();
            // FUTURE EXTENSION: structural IF simplification, disabled for now.
            // IF(x, TRUE, FALSE) -> x  and  IF(x, FALSE, TRUE) -> NOT(x) are only
            // safe when x can never evaluate to null: IF() treats a null condition
            // as false, whereas a bare x / NOT(x) propagates the null. The formatter
            // can't prove x is non-null, so it leaves these expressions untouched.
            // To re-enable, restore isBooleanLiteral above and this block:
            //
            // if (name === "IF" && args.length === 3) {
            //     const [condition, thenBranch, elseBranch] = args;
            //     if (isBooleanLiteral(thenBranch, "TRUE") && isBooleanLiteral(elseBranch, "FALSE")) {
            //         return condition;
            //     }
            //     if (isBooleanLiteral(thenBranch, "FALSE") && isBooleanLiteral(elseBranch, "TRUE")) {
            //         return { type: "Call", name: "NOT", args: [condition] };
            //     }
            // }
            return { type: "Call", name, args };
        }
        case "Ident": {
            const upper = node.value.toUpperCase();
            return UPPERCASE_CONSTANTS.has(upper) ? { type: "Ident", value: upper } : node;
        }
        default:
            return node;
    }
};
//#endregion

//#region Printer
/**
 * Renders a node on a single line.
 * @param {FormulaNode} node Node to print.
 * @returns {string} Single-line text.
 */
const renderInline = (node) => {
    switch (node.type) {
        case "Call":
            return `${node.name}(${node.args.map(renderInline).join(", ")})`;
        case "Binary":
            return `${renderInline(node.left)} ${node.op} ${renderInline(node.right)}`;
        case "Unary":
            return `${node.op}${renderInline(node.operand)}`;
        case "Group":
            return `(${renderInline(node.expr)})`;
        default:
            return node.value;
    }
};

/**
 * Checks whether a node contains an AND() or OR() call anywhere in its subtree.
 * @param {FormulaNode} node Node to inspect.
 * @returns {boolean} True if a boolean call is present.
 */
const containsBooleanCall = (node) => {
    switch (node.type) {
        case "Call":
            return node.name === "AND" || node.name === "OR" || node.args.some(containsBooleanCall);
        case "Binary":
            return containsBooleanCall(node.left) || containsBooleanCall(node.right);
        case "Unary":
            return containsBooleanCall(node.operand);
        case "Group":
            return containsBooleanCall(node.expr);
        default:
            return false;
    }
};

const BREAKABLE_BINARY_OPS = new Set(["+", "&"]);

/**
 * Flattens a left-nested chain of the same binary operator, e.g. ((a & b) & c) into [a, b, c].
 * @param {FormulaNode} node Binary node at the top of the chain.
 * @returns {FormulaNode[]} Operands in source order.
 */
const flattenBinaryChain = (node) => {
    const { op } = node;
    const parts = [];
    const walk = (current) => {
        if (current.type === "Binary" && current.op === op) {
            walk(current.left);
            parts.push(current.right);
        } else {
            parts.push(current);
        }
    };
    walk(node);
    return parts;
};

/**
 * Creates a layout-aware renderer bound to an indentation base and options.
 * @param {string} baseIndent Leading indentation of the owning tag.
 * @param {Required<FormatOptions>} options Resolved options.
 * @returns {(node: FormulaNode, level: number, startColumnOverride?: number) => string} Render function.
 */
const createRenderer = (baseIndent, { printWidth, tabWidth, useTabs }) => {
    const indentUnit = useTabs ? "\t" : " ".repeat(tabWidth);
    const indentAt = (level) => baseIndent + indentUnit.repeat(level);
    const columnAt = (level) => visualWidth(baseIndent, tabWidth) + level * tabWidth;

    const render = (node, level, startColumnOverride) => {
        const startColumn = startColumnOverride ?? columnAt(level);

        if (node.type === "Call") {
            const inline = renderInline(node);
            const isBoolean = node.name === "AND" || node.name === "OR";
            const mustBreak =
                isBoolean || node.args.some(containsBooleanCall) || startColumn + inline.length > printWidth;
            if (!mustBreak) {
                return inline;
            }
            const args = node.args.map((arg) => indentAt(level + 1) + render(arg, level + 1)).join(",\n");
            return `${node.name}(\n${args}\n${indentAt(level)})`;
        }

        if (node.type === "Binary") {
            const inline = renderInline(node);
            const fits = !containsBooleanCall(node) && startColumn + inline.length <= printWidth;
            if (fits) {
                return inline;
            }
            if (BREAKABLE_BINARY_OPS.has(node.op)) {
                const parts = flattenBinaryChain(node);
                return parts
                    .map((part, index) => {
                        const rendered = render(part, level, index === 0 ? startColumn : undefined);
                        const prefix = index === 0 ? "" : indentAt(level);
                        const suffix = index < parts.length - 1 ? ` ${node.op}` : "";
                        return `${prefix}${rendered}${suffix}`;
                    })
                    .join("\n");
            }
            // Non-breakable operator that still overflows: recurse so nested chains can expand.
            const left = render(node.left, level, startColumn);
            const right = render(node.right, level);
            return `${left} ${node.op} ${right}`;
        }

        return renderInline(node);
    };

    return render;
};
//#endregion

/**
 * Formats a single formula expression string according to the project convention.
 * @param {string} source Decoded formula text (no XML entities for < > &).
 * @param {string} baseIndent Leading indentation of the owning tag.
 * @param {FormatOptions} [options] Prettier options (printWidth, tabWidth, useTabs).
 * @param {number} [topStartColumn] Column where the top-level expression begins (tag-aware).
 * @returns {string} The formatted formula (single- or multi-line, without tags).
 */
export const formatFormulaExpression = (source, baseIndent, options, topStartColumn) => {
    const ast = transform(parse(tokenize(source)));
    const render = createRenderer(baseIndent, resolveOptions(options));
    return render(ast, 0, topStartColumn);
};

/**
 * Formats a formula on a single line with no indentation or line breaks, keeping only the
 * canonical rewrites (operators, upper-casing, entities, spacing). Used for very long formulas.
 * @param {string} source Decoded formula text (no XML entities for < > &).
 * @returns {string} The single-line formula.
 */
const compactFormulaExpression = (source) => renderInline(transform(parse(tokenize(source))));

/**
 * Rewrites every formula tag in the given XML source with a canonically formatted body.
 * Parse failures leave the original tag untouched so malformed input is never corrupted.
 * A formula whose formatted body exceeds {@link MAX_FORMATTED_LENGTH} characters gets no layout:
 * it keeps its own line breaks if it has any (entities decoded, line ends trimmed), otherwise it
 * is written on a single line.
 * @param {string} source The full XML metadata source.
 * @param {FormatOptions} [options] Prettier options (printWidth, tabWidth, useTabs).
 * @returns {string} The source with formula tags reformatted.
 */
export const normalizeFormulasInSource = (source, options) => {
    const resolved = resolveOptions(options);
    const tagPattern = new RegExp(`^([ \\t]*)<(${FORMULA_TAGS.join("|")})>([\\s\\S]*?)</\\2>`, "gm");
    return source.replace(tagPattern, (fullMatch, baseIndent, tag, rawInner) => {
        try {
            const decoded = decodeEntities(rawInner.trim());
            if (decoded === "") {
                return fullMatch;
            }
            if (CONDITIONAL_FORMULA_TAGS.has(tag) && (rawInner.includes("<") || !decoded.includes("("))) {
                return fullMatch;
            }
            const isFlowTag = FLOW_FORMULA_TAGS.has(tag);
            const openTagLength = tag.length + 2; // "<" + tag + ">"
            const topStartColumn = visualWidth(baseIndent, resolved.tabWidth) + openTagLength;
            const formatted = formatFormulaExpression(decoded, baseIndent, resolved, topStartColumn);
            let body = formatted;
            if (formatted.length > MAX_FORMATTED_LENGTH) {
                if (decoded.includes("\n")) {
                    // Already broken into lines: keep the author's layout, only decode entities and trim line ends.
                    const kept = decodeEntities(rawInner).replaceAll(/[ \t]+(?=\r?\n)/g, "");
                    return `${baseIndent}<${tag}>${encodeForXml(kept)}</${tag}>`;
                }
                body = compactFormulaExpression(decoded);
            }
            const encoded = encodeForXml(body);
            // Multi-line formulas get a newline before and after the body for readability; single-line
            // formulas and flow tags (see FLOW_FORMULA_TAGS) stay inline, with continuation lines indented.
            // xmlWhitespaceSensitivity:preserve keeps these newlines.
            if (encoded.includes("\n") && !isFlowTag) {
                return `${baseIndent}<${tag}>\n${baseIndent}${encoded}\n${baseIndent}</${tag}>`;
            }
            return `${baseIndent}<${tag}>${encoded}</${tag}>`;
        } catch {
            return fullMatch;
        }
    });
};

export const __testables = { decodeEntities, encodeForXml, tokenize, parse, transform };
