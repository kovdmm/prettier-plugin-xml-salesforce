import { describe, expect, it } from "vitest";
import { formatFormulaExpression, normalizeFormulasInSource, __testables } from "../../src/preprocessors/formula.js";

const { decodeEntities, encodeForXml } = __testables;

describe("formulaFormatter", () => {
    describe("decodeEntities", () => {
        it("decodes structural and non-structural entities alike", () => {
            expect(decodeEntities("&apos;Yes&apos;")).toBe("'Yes'");
            expect(decodeEntities("A &amp;&amp; B")).toBe("A && B");
            expect(decodeEntities("x &lt;= 5 &amp;&amp; y &gt; 1")).toBe("x <= 5 && y > 1");
            expect(decodeEntities("&quot;q&quot; &#39;s&#39;")).toBe("\"q\" 's'");
        });
    });

    describe("encodeForXml", () => {
        it("re-escapes only < > & and leaves quotes literal", () => {
            expect(encodeForXml("x < 5 && y > 1")).toBe("x &lt; 5 &amp;&amp; y &gt; 1");
            expect(encodeForXml("ISPICKVAL(Type, 'A')")).toBe("ISPICKVAL(Type, 'A')");
        });
    });

    describe("formatFormulaExpression", () => {
        it("keeps a simple field reference on one line", () => {
            expect(formatFormulaExpression("Child_Account__r.BillingCity", "    ")).toBe(
                "Child_Account__r.BillingCity",
            );
        });

        it("collapses redundant whitespace in a single-line function call", () => {
            expect(formatFormulaExpression("TEXT( Owner:User.Unit__c )", "    ")).toBe("TEXT(Owner:User.Unit__c)");
        });

        it("always expands AND across multiple lines", () => {
            const result = formatFormulaExpression(
                "AND(ISPICKVAL(Type, 'ESG Interaction'), ISPICKVAL(Type, ''))",
                "    ",
            );
            expect(result).toBe(
                ["AND(", "        ISPICKVAL(Type, 'ESG Interaction'),", "        ISPICKVAL(Type, '')", "    )"].join(
                    "\n",
                ),
            );
        });

        it("converts infix && into AND()", () => {
            const result = formatFormulaExpression("ISPICKVAL(A, 'Yes') && ISBLANK(B) && C = FALSE", "    ");
            expect(result).toBe(
                ["AND(", "        ISPICKVAL(A, 'Yes'),", "        ISBLANK(B),", "        C = FALSE", "    )"].join(
                    "\n",
                ),
            );
        });

        it("converts infix || into OR() and respects && precedence", () => {
            const result = formatFormulaExpression("a && b || c", "    ");
            expect(result).toBe(
                ["OR(", "        AND(", "            a,", "            b", "        ),", "        c", "    )"].join(
                    "\n",
                ),
            );
        });

        it("keeps NOT(ISPICKVAL(...)) inline", () => {
            expect(formatFormulaExpression("NOT(ISPICKVAL(Type, ''))", "    ")).toBe("NOT(ISPICKVAL(Type, ''))");
        });

        it("expands OR nested inside NOT", () => {
            const result = formatFormulaExpression("NOT(OR(a, b))", "    ");
            expect(result).toBe(
                ["NOT(", "        OR(", "            a,", "            b", "        )", "    )"].join("\n"),
            );
        });

        it("breaks a non-boolean call only when it exceeds printWidth", () => {
            const longArg = "Some_Really_Long_Field_Name_That_Pushes_The_Line_Over__c";
            const result = formatFormulaExpression(`TEXT(${longArg})`, "    ", { printWidth: 40 });
            expect(result).toBe([`TEXT(`, `        ${longArg}`, `    )`].join("\n"));
        });

        it("keeps & concatenation untouched and inline when short", () => {
            expect(formatFormulaExpression("First__c & ' ' & Last__c", "    ")).toBe("First__c & ' ' & Last__c");
        });

        it("converts <> to !=", () => {
            expect(formatFormulaExpression("TEXT(Status__c) <> 'Closed'", "    ")).toBe("TEXT(Status__c) != 'Closed'");
        });

        it("splits a long concatenation chain across lines", () => {
            const result = formatFormulaExpression("A__c & B__c & C__c & D__c", "    ", { printWidth: 20 });
            expect(result).toBe(["A__c &", "    B__c &", "    C__c &", "    D__c"].join("\n"));
        });

        it("normalizes boolean literals to upper case", () => {
            expect(formatFormulaExpression("ISBLANK(X__c) = tRuE", "    ")).toBe("ISBLANK(X__c) = TRUE");
            expect(formatFormulaExpression("IsActive__c = False", "    ")).toBe("IsActive__c = FALSE");
        });

        it("uppercases function names and the NULL constant but not field references", () => {
            expect(formatFormulaExpression("if(isblank(Owner_Unit__c), null, Owner_Unit__c)", "    ")).toBe(
                "IF(ISBLANK(Owner_Unit__c), NULL, Owner_Unit__c)",
            );
        });

        // Structural IF simplification is a disabled future extension (not null-safe).
        // IF(x, TRUE, FALSE) and IF(x, FALSE, TRUE) are left as written; only the
        // boolean literals are upper-cased and whitespace normalized.
        it("leaves IF(x, TRUE, FALSE) as written (structural simplification disabled)", () => {
            expect(formatFormulaExpression("IF(ISPICKVAL(Type, 'A'), true, false)", "    ")).toBe(
                "IF(ISPICKVAL(Type, 'A'), TRUE, FALSE)",
            );
        });

        it("leaves IF(x, FALSE, TRUE) as written (structural simplification disabled)", () => {
            expect(formatFormulaExpression("IF(ISPICKVAL(Type, 'A'), FALSE, TRUE)", "    ")).toBe(
                "IF(ISPICKVAL(Type, 'A'), FALSE, TRUE)",
            );
        });

        it("collapses redundant nested parentheses around an atomic node", () => {
            expect(formatFormulaExpression("(((ISBLANK(X__c))))", "    ")).toBe("ISBLANK(X__c)");
        });

        it("collapses redundant nested parentheses to a single pair around an expression", () => {
            expect(formatFormulaExpression("((A__c + B__c))", "    ")).toBe("(A__c + B__c)");
            expect(formatFormulaExpression("(((A__c = B__c)))", "    ")).toBe("(A__c = B__c)");
        });

        it("converts unary ! into NOT()", () => {
            expect(formatFormulaExpression("!ISBLANK(X__c)", "    ")).toBe("NOT(ISBLANK(X__c))");
            expect(formatFormulaExpression("!(ISPICKVAL(Type, 'A') && ISBLANK(B__c))", "    ")).toBe(
                [
                    "NOT(",
                    "        AND(",
                    "            ISPICKVAL(Type, 'A'),",
                    "            ISBLANK(B__c)",
                    "        )",
                    "    )",
                ].join("\n"),
            );
        });

        it("binds unary ! tighter than && when converting to AND()", () => {
            const result = formatFormulaExpression("!A__c && B__c", "    ");
            expect(result).toBe(["AND(", "        NOT(A__c),", "        B__c", "    )"].join("\n"));
        });

        it("keeps a short CASE() on a single line", () => {
            expect(formatFormulaExpression("CASE(Lang__c, 'de', 'Hallo', 'fr', 'Bonjour', 'Hi')", "    ")).toBe(
                "CASE(Lang__c, 'de', 'Hallo', 'fr', 'Bonjour', 'Hi')",
            );
        });

        it("expands CASE() when an argument contains a boolean call", () => {
            const result = formatFormulaExpression("CASE(TEXT(X__c), 'a', IF(AND(A__c, B__c), 1, 2), 0)", "    ");
            expect(result).toBe(
                [
                    "CASE(",
                    "        TEXT(X__c),",
                    "        'a',",
                    "        IF(",
                    "            AND(",
                    "                A__c,",
                    "                B__c",
                    "            ),",
                    "            1,",
                    "            2",
                    "        ),",
                    "        0",
                    "    )",
                ].join("\n"),
            );
        });

        it("keeps parentheses that carry operator precedence", () => {
            expect(formatFormulaExpression("A__c - (B__c - C__c)", "    ")).toBe("A__c - (B__c - C__c)");
            expect(formatFormulaExpression("A__c * (B__c + C__c)", "    ")).toBe("A__c * (B__c + C__c)");
        });

        it("does not add parentheses around naturally-precedent operators", () => {
            expect(formatFormulaExpression("A__c * B__c + C__c", "    ")).toBe("A__c * B__c + C__c");
        });

        it("round-trips an escaped quote inside a string literal", () => {
            expect(formatFormulaExpression("IF(X__c, 'it\\'s', 'no')", "    ")).toBe("IF(X__c, 'it\\'s', 'no')");
        });

        it("keeps cross-object paths with : and $ references verbatim", () => {
            expect(
                formatFormulaExpression("IF(ISBLANK($User.Unit__c), Owner:User.Alias, $Setup.Cfg__c.Val__c)", "    "),
            ).toBe("IF(ISBLANK($User.Unit__c), Owner:User.Alias, $Setup.Cfg__c.Val__c)");
        });

        it("leaves a numeric IF(x, 1, 0) untouched", () => {
            expect(formatFormulaExpression("IF(ISPICKVAL(Type, 'A'), 1, 0)", "    ")).toBe(
                "IF(ISPICKVAL(Type, 'A'), 1, 0)",
            );
        });

        it("does not simplify IF(x, TRUE, FALSE) even when nested inside AND()", () => {
            const result = formatFormulaExpression("AND(IF(A__c, TRUE, FALSE), B__c)", "    ");
            expect(result).toBe(["AND(", "        IF(A__c, TRUE, FALSE),", "        B__c", "    )"].join("\n"));
        });

        it("does not simplify IF(x, FALSE, TRUE) even when nested inside OR()", () => {
            const result = formatFormulaExpression("OR(X__c, IF(Y__c, FALSE, TRUE))", "    ");
            expect(result).toBe(["OR(", "        X__c,", "        IF(Y__c, FALSE, TRUE)", "    )"].join("\n"));
        });

        it("keeps a zero-argument function call inline", () => {
            expect(formatFormulaExpression("TODAY()", "    ")).toBe("TODAY()");
        });

        it("renders unary minus without a trailing space", () => {
            expect(formatFormulaExpression("-Amount__c", "    ")).toBe("-Amount__c");
        });

        it("is idempotent - reformatting its own output is a no-op", () => {
            const once = formatFormulaExpression("ISPICKVAL(A, 'Yes') && ISBLANK(B) && C = FALSE", "    ");
            expect(formatFormulaExpression(once, "    ")).toBe(once);
        });

        it("is idempotent for a wrapped concatenation chain", () => {
            const once = formatFormulaExpression("A__c & B__c & C__c & D__c", "    ", { printWidth: 20 });
            expect(formatFormulaExpression(once, "    ", { printWidth: 20 })).toBe(once);
        });
    });

    describe("normalizeFormulasInSource", () => {
        it("reformats an errorConditionFormula tag with the canonical style", () => {
            const source = [
                "    <errorConditionFormula>ISPICKVAL(Type, &apos;A&apos;) &amp;&amp; ISBLANK(B__c)</errorConditionFormula>",
            ].join("\n");
            const result = normalizeFormulasInSource(source);
            expect(result).toBe(
                [
                    "    <errorConditionFormula>",
                    "    AND(",
                    "        ISPICKVAL(Type, 'A'),",
                    "        ISBLANK(B__c)",
                    "    )",
                    "    </errorConditionFormula>",
                ].join("\n"),
            );
        });

        it("keeps a short formula field inline", () => {
            const source = "    <formula>Child_Account__r.BillingCity</formula>";
            expect(normalizeFormulasInSource(source)).toBe(source);
        });

        it("re-escapes comparison operators back to entities", () => {
            const source = "    <errorConditionFormula>Parent__r.Id  =  Child__r.Id</errorConditionFormula>";
            expect(normalizeFormulasInSource(source)).toBe(
                "    <errorConditionFormula>Parent__r.Id = Child__r.Id</errorConditionFormula>",
            );
        });

        it("leaves malformed formulas untouched", () => {
            const source = "    <formula>/* not parseable ( </formula>";
            expect(normalizeFormulasInSource(source)).toBe(source);
        });

        it("re-escapes < and & even when they sit inside a string literal", () => {
            const source = "    <formula>IF(X__c, &quot;a &lt; b &amp;&amp; c&quot;, &quot;&quot;)</formula>";
            expect(normalizeFormulasInSource(source)).toBe(
                '    <formula>IF(X__c, "a &lt; b &amp;&amp; c", "")</formula>',
            );
        });

        it("converts the <> operator but leaves <> that sits inside a string", () => {
            const source = "    <formula>IF(A__c &lt;&gt; B__c, &apos;x &lt;&gt; y&apos;, &apos;&apos;)</formula>";
            expect(normalizeFormulasInSource(source)).toBe(
                "    <formula>IF(A__c != B__c, 'x &lt;&gt; y', '')</formula>",
            );
        });

        it("is idempotent across a second pass", () => {
            const source =
                "    <errorConditionFormula>ISPICKVAL(Type, &apos;A&apos;) &amp;&amp; ISBLANK(B__c)</errorConditionFormula>";
            const once = normalizeFormulasInSource(source);
            expect(normalizeFormulasInSource(once)).toBe(once);
        });

        it("formats a <defaultValue> that holds a formula", () => {
            const source =
                "    <defaultValue>CASE($User.Unit__c ,\n&apos;A&apos;, &apos;B&apos;,\n&apos;&apos;)</defaultValue>";
            expect(normalizeFormulasInSource(source)).toBe(
                "    <defaultValue>CASE($User.Unit__c, 'A', 'B', '')</defaultValue>",
            );
        });

        it("formats a flow <filterFormula> with {!...} merge fields", () => {
            const source = [
                "        <filterFormula>OR(",
                "            ISNEW(),",
                "            ISCHANGED({!$Record.BillingCity}),",
                "            AND({!$Record.IsPersonAccount}, ISCHANGED({!$Record.BillingLatitude}))",
                "        )",
                "        </filterFormula>",
            ].join("\n");
            expect(normalizeFormulasInSource(source)).toBe(
                [
                    "        <filterFormula>",
                    "        OR(",
                    "            ISNEW(),",
                    "            ISCHANGED({!$Record.BillingCity}),",
                    "            AND(",
                    "                {!$Record.IsPersonAccount},",
                    "                ISCHANGED({!$Record.BillingLatitude})",
                    "            )",
                    "        )",
                    "        </filterFormula>",
                ].join("\n"),
            );
        });

        it("indents with the given tabWidth", () => {
            const source = "  <formula>AND(A__c, B__c)</formula>";
            expect(normalizeFormulasInSource(source, { tabWidth: 2 })).toBe(
                ["  <formula>", "  AND(", "    A__c,", "    B__c", "  )", "  </formula>"].join("\n"),
            );
        });

        it("indents with tabs when useTabs is set", () => {
            const source = "\t<formula>AND(A__c, B__c)</formula>";
            expect(normalizeFormulasInSource(source, { tabWidth: 4, useTabs: true })).toBe(
                ["\t<formula>", "\tAND(", "\t\tA__c,", "\t\tB__c", "\t)", "\t</formula>"].join("\n"),
            );
        });

        it("leaves plain-literal and nested <defaultValue> content untouched", () => {
            for (const source of [
                "    <defaultValue>true</defaultValue>",
                "    <defaultValue>0</defaultValue>",
                "    <defaultValue>\n        <stringValue>Draft (pending review)</stringValue>\n    </defaultValue>",
            ]) {
                expect(normalizeFormulasInSource(source)).toBe(source);
            }
        });

        // Characterization of current parser limits: these inputs are skipped rather
        // than reformatted. If the tokenizer/parser learns to handle them, update here.
        it("leaves a formula with whitespace around a path dot untouched", () => {
            const source = "    <formula>Account__r . Name</formula>";
            expect(normalizeFormulasInSource(source)).toBe(source);
        });

        it("leaves a formula using scientific notation untouched", () => {
            const source = "    <formula>FLOOR(X__c / 1.5e3)</formula>";
            expect(normalizeFormulasInSource(source)).toBe(source);
        });
    });
});
