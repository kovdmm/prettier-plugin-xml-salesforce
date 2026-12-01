import { describe, expect, it } from "vitest";
import { isFlowElement, normalizeFlowTagsInSource } from "../../src/preprocessors/flow-tag.js";

describe("flowFormatter", () => {
    describe("isFlowElement", () => {
        it("recognizes an element node named flow (case-insensitive)", () => {
            expect(isFlowElement({ name: "element", Name: "flow" })).toBe(true);
            expect(isFlowElement({ name: "element", Name: "Flow" })).toBe(true);
        });

        it("rejects non-flow or non-element nodes", () => {
            expect(isFlowElement({ name: "element", Name: "formula" })).toBe(false);
            expect(isFlowElement({ name: "chardata", Name: "flow" })).toBe(false);
            expect(isFlowElement(null)).toBe(false);
            expect(isFlowElement({ name: "element" })).toBe(false);
        });
    });

    describe("normalizeFlowTagsInSource", () => {
        it("collapses a multi-line flow value onto a single line", () => {
            const source = "    <flow>\n        My_Flow_Name\n    </flow>";
            expect(normalizeFlowTagsInSource(source)).toBe("    <flow>My_Flow_Name</flow>");
        });

        it("drops a trailing semicolon", () => {
            expect(normalizeFlowTagsInSource("<flow>My_Flow_Name;</flow>")).toBe("<flow>My_Flow_Name</flow>");
        });

        it("collapses internal whitespace to a single space", () => {
            expect(normalizeFlowTagsInSource("<flow>  A    B  </flow>")).toBe("<flow>A B</flow>");
        });

        it("normalizes every flow tag in the source", () => {
            const source = "<flow> A </flow>\n<flow>B;</flow>";
            expect(normalizeFlowTagsInSource(source)).toBe("<flow>A</flow>\n<flow>B</flow>");
        });

        it("leaves other tags untouched", () => {
            const source = "<formula>A &amp; B</formula>";
            expect(normalizeFlowTagsInSource(source)).toBe(source);
        });

        it("handles an empty flow tag", () => {
            expect(normalizeFlowTagsInSource("<flow></flow>")).toBe("<flow></flow>");
        });
    });
});
