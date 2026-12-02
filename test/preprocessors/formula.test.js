import { describe, expect, it } from "vitest";
import { formatFormulaExpression, normalizeFormulasInSource, __testables } from "../../src/preprocessors/formula.js";

const { decodeEntities, encodeForXml } = __testables;

const lines = (...parts) => parts.join("\n");
const format = (source, options) => formatFormulaExpression(source, "", options);

describe("formulaFormatter", () => {
    describe("entities", () => {
        it("decodes all entities", () => {
            expect(decodeEntities("&apos;a&apos; &amp;&amp; x &lt;= 5 &gt; &quot;b&quot; &#39;")).toBe(
                "'a' && x <= 5 > \"b\" '",
            );
        });

        it("re-escapes only < > & and leaves quotes literal", () => {
            expect(encodeForXml("x < 5 && y > 1 'a'")).toBe("x &lt; 5 &amp;&amp; y &gt; 1 'a'");
        });
    });

    describe("formatFormulaExpression", () => {
        it.each([
            ["Account__r.Name", "Account__r.Name"],
            ["TEXT( A__c )", "TEXT(A__c)"],
            ["TODAY()", "TODAY()"],
            ["-A__c", "-A__c"],
            ["First__c & ' ' & Last__c", "First__c & ' ' & Last__c"],
            ["A__c <> 'x'", "A__c != 'x'"],
            ["ISBLANK(A__c) = tRuE", "ISBLANK(A__c) = TRUE"],
            ["A__c = False", "A__c = FALSE"],
            ["if(isblank(A__c), null, A__c)", "IF(ISBLANK(A__c), NULL, A__c)"],
            ["!ISBLANK(A__c)", "NOT(ISBLANK(A__c))"],
            ["NOT(ISPICKVAL(A__c, ''))", "NOT(ISPICKVAL(A__c, ''))"],
            ["CASE(A__c, 'x', 1, 'y', 2, 0)", "CASE(A__c, 'x', 1, 'y', 2, 0)"],
            ["IF(A__c, 'it\\'s', 'no')", "IF(A__c, 'it\\'s', 'no')"],
            [
                "IF(ISBLANK($User.A__c), Owner:User.B__c, $Setup.C__c.D__c)",
                "IF(ISBLANK($User.A__c), Owner:User.B__c, $Setup.C__c.D__c)",
            ],
        ])("formats %j inline", (source, expected) => {
            expect(format(source)).toBe(expected);
        });

        it.each([
            ["IF(A__c, true, false)", "IF(A__c, TRUE, FALSE)"],
            ["IF(A__c, FALSE, TRUE)", "IF(A__c, FALSE, TRUE)"],
        ])("does not simplify %j (structural IF simplification is disabled)", (source, expected) => {
            expect(format(source)).toBe(expected);
        });

        it.each([
            ["(((ISBLANK(A__c))))", "ISBLANK(A__c)"],
            ["((A__c + B__c))", "(A__c + B__c)"],
            ["(((A__c = B__c)))", "(A__c = B__c)"],
            ["A__c - (B__c - C__c)", "A__c - (B__c - C__c)"],
            ["A__c * (B__c + C__c)", "A__c * (B__c + C__c)"],
            ["A__c * B__c + C__c", "A__c * B__c + C__c"],
        ])("handles parentheses in %j", (source, expected) => {
            expect(format(source)).toBe(expected);
        });

        it("always expands AND", () => {
            expect(format("AND(A__c, B__c)")).toBe(lines("AND(", "    A__c,", "    B__c", ")"));
        });

        it("converts infix && into AND()", () => {
            expect(format("A__c && B__c && C__c = FALSE")).toBe(
                lines("AND(", "    A__c,", "    B__c,", "    C__c = FALSE", ")"),
            );
        });

        it("converts infix || into OR() and respects && precedence", () => {
            expect(format("a && b || c")).toBe(
                lines("OR(", "    AND(", "        a,", "        b", "    ),", "    c", ")"),
            );
        });

        it("expands OR nested inside NOT", () => {
            expect(format("NOT(OR(a, b))")).toBe(lines("NOT(", "    OR(", "        a,", "        b", "    )", ")"));
        });

        it("binds unary ! tighter than &&", () => {
            expect(format("!A__c && B__c")).toBe(lines("AND(", "    NOT(A__c),", "    B__c", ")"));
        });

        it("converts ! on a group into NOT(AND(...))", () => {
            expect(format("!(A__c && B__c)")).toBe(
                lines("NOT(", "    AND(", "        A__c,", "        B__c", "    )", ")"),
            );
        });

        it("expands a call whose argument contains a boolean call", () => {
            expect(format("CASE(A__c, 'a', IF(AND(B__c, C__c), 1, 2), 0)")).toBe(
                lines(
                    "CASE(",
                    "    A__c,",
                    "    'a',",
                    "    IF(",
                    "        AND(",
                    "            B__c,",
                    "            C__c",
                    "        ),",
                    "        1,",
                    "        2",
                    "    ),",
                    "    0",
                    ")",
                ),
            );
        });

        it("keeps IF(x, TRUE, FALSE) as written inside AND()", () => {
            expect(format("AND(IF(A__c, TRUE, FALSE), B__c)")).toBe(
                lines("AND(", "    IF(A__c, TRUE, FALSE),", "    B__c", ")"),
            );
        });

        it("breaks a non-boolean call only when it exceeds printWidth", () => {
            expect(format("TEXT(Some_Long_Field__c)", { printWidth: 10 })).toBe(
                lines("TEXT(", "    Some_Long_Field__c", ")"),
            );
        });

        it("splits a long concatenation chain across lines", () => {
            expect(format("A__c & B__c & C__c & D__c", { printWidth: 20 })).toBe(
                lines("A__c &", "B__c &", "C__c &", "D__c"),
            );
        });

        it.each([
            ["A__c && B__c && C__c = FALSE", undefined],
            ["A__c & B__c & C__c & D__c", { printWidth: 20 }],
        ])("is idempotent for %j", (source, options) => {
            const once = format(source, options);
            expect(format(once, options)).toBe(once);
        });
    });

    describe("normalizeFormulasInSource", () => {
        it("reformats a tag with the canonical style", () => {
            const source = "    <errorConditionFormula>A__c &amp;&amp; ISBLANK(B__c)</errorConditionFormula>";
            expect(normalizeFormulasInSource(source)).toBe(
                lines(
                    "    <errorConditionFormula>",
                    "    AND(",
                    "        A__c,",
                    "        ISBLANK(B__c)",
                    "    )",
                    "    </errorConditionFormula>",
                ),
            );
        });

        it("is idempotent", () => {
            const once = normalizeFormulasInSource("    <formula>A__c &amp;&amp; B__c</formula>");
            expect(normalizeFormulasInSource(once)).toBe(once);
        });

        it("keeps a short formula inline", () => {
            const source = "    <formula>Account__r.Name</formula>";
            expect(normalizeFormulasInSource(source)).toBe(source);
        });

        it("re-escapes < and & but keeps quotes literal, even inside strings", () => {
            expect(
                normalizeFormulasInSource(
                    "    <formula>IF(A__c &lt; B__c, &quot;x &amp; y&quot;, &apos;&apos;)</formula>",
                ),
            ).toBe(`    <formula>IF(A__c &lt; B__c, "x &amp; y", '')</formula>`);
        });

        it("converts the <> operator but not <> inside a string", () => {
            expect(
                normalizeFormulasInSource("    <formula>IF(A__c &lt;&gt; B__c, &apos;x &lt;&gt; y&apos;, 1)</formula>"),
            ).toBe("    <formula>IF(A__c != B__c, 'x &lt;&gt; y', 1)</formula>");
        });

        it("formats flow merge fields as single identifiers", () => {
            const source = "        <filterFormula>AND({!$Record.A__c}, ISCHANGED({!$Record.B__c}))</filterFormula>";
            expect(normalizeFormulasInSource(source)).toBe(
                lines(
                    "        <filterFormula>AND(",
                    "            {!$Record.A__c},",
                    "            ISCHANGED({!$Record.B__c})",
                    "        )</filterFormula>",
                ),
            );
        });

        it("adds no line break right inside a flow tag, which Salesforce would trim", () => {
            const source = "        <expression>TEXT(A__c) &amp; B__c</expression>";
            expect(normalizeFormulasInSource(source, { printWidth: 30 })).toBe(
                lines("        <expression>TEXT(A__c) &amp;", "        B__c</expression>"),
            );
        });

        it("formats a <defaultValue> that holds a formula, with literal quotes", () => {
            expect(
                normalizeFormulasInSource("    <defaultValue>CASE(A__c ,\n&apos;x&apos;, 1,\n0)</defaultValue>"),
            ).toBe("    <defaultValue>CASE(A__c, 'x', 1, 0)</defaultValue>");
        });

        it.each(["expression", "filterFormula"])("formats a flow <%s> with literal quotes", (tag) => {
            expect(normalizeFormulasInSource(`    <${tag}>CASE(A__c, &apos;x&apos;, &quot;y&quot;, 0)</${tag}>`)).toBe(
                `    <${tag}>CASE(A__c, 'x', "y", 0)</${tag}>`,
            );
        });

        it.each(["defaultValue", "expression"])("leaves plain and nested <%s> content untouched", (tag) => {
            for (const inner of ["true", "0", "{!$Record.A__c}", "\n        <value>f(x)</value>\n    "]) {
                const source = `    <${tag}>${inner}</${tag}>`;
                expect(normalizeFormulasInSource(source)).toBe(source);
            }
        });

        it("indents with the given tabWidth", () => {
            expect(normalizeFormulasInSource("  <formula>AND(A__c, B__c)</formula>", { tabWidth: 2 })).toBe(
                lines("  <formula>", "  AND(", "    A__c,", "    B__c", "  )", "  </formula>"),
            );
        });

        it("indents with tabs when useTabs is set", () => {
            expect(normalizeFormulasInSource("\t<formula>AND(A__c, B__c)</formula>", { useTabs: true })).toBe(
                lines("\t<formula>", "\tAND(", "\t\tA__c,", "\t\tB__c", "\t)", "\t</formula>"),
            );
        });

        it("writes a formula on a single line when its formatted body exceeds 2000 characters", () => {
            const fields = Array.from({ length: 200 }, (_, index) => `Field_${index}__c`);
            const source = `    <formula>and(  ${fields.join("  ,  ")}  )</formula>`;
            expect(normalizeFormulasInSource(source)).toBe(`    <formula>AND(${fields.join(", ")})</formula>`);
        });

        it("keeps the existing lines of a formula over 2000 characters, decoding entities", () => {
            const fields = Array.from({ length: 200 }, (_, index) => `Field_${index}__c`);
            const source = `    <formula>\n  AND(  \n${fields.map((field) => `      ${field} = &quot;x&quot;`).join(",\n")}\n  )\n    </formula>`;
            const expected = source.replaceAll("&quot;", '"').replace("AND(  ", "AND(");
            expect(normalizeFormulasInSource(source)).toBe(expected);
        });

        it("formats a formula whose formatted body fits within 2000 characters", () => {
            const args = Array.from({ length: 20 }, (_, index) => `Field_${index}__c`).join(", ");
            expect(normalizeFormulasInSource(`    <formula>AND(${args})</formula>`)).not.toContain(`AND(${args})`);
        });

        // Current parser limits: these inputs are skipped rather than reformatted.
        // If the tokenizer/parser learns to handle them, update here.
        it.each(["/* not parseable ( ", "Account__r . Name", "FLOOR(A__c / 1.5e3)"])(
            "leaves unsupported formula %j untouched",
            (inner) => {
                const source = `    <formula>${inner}</formula>`;
                expect(normalizeFormulasInSource(source)).toBe(source);
            },
        );
    });
});
