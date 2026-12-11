import { describe, expect, it } from "vitest";
import { continueList, descriptionSummary, wrapBold } from "./markdown-editing";

describe("wrapBold", () => {
  it("wraps the selection and keeps it selected", () => {
    expect(wrapBold("say hi now", 4, 6)).toEqual({ text: "say **hi** now", start: 6, end: 8 });
  });
  it("inserts markers with the caret between when nothing is selected", () => {
    expect(wrapBold("ab", 1, 1)).toEqual({ text: "a****b", start: 3, end: 3 });
  });
});

describe("continueList", () => {
  it("continues a bullet list", () => {
    const text = "- one";
    expect(continueList(text, text.length)).toEqual({ text: "- one\n- ", start: 8, end: 8 });
  });
  it("increments a numbered list and keeps indent", () => {
    const text = "  3. three";
    expect(continueList(text, text.length)?.text).toBe("  3. three\n  4. ");
  });
  it("ends the list on an empty item", () => {
    expect(continueList("- one\n- ", 8)).toEqual({ text: "- one\n", start: 6, end: 6 });
  });
  it("ignores lines that are not list items", () => {
    expect(continueList("plain text", 10)).toBeNull();
  });
  it("ignores a caret inside the marker", () => {
    expect(continueList("- one", 1)).toBeNull();
  });
});

describe("descriptionSummary", () => {
  it("uses the first non-empty line without markers", () => {
    expect(descriptionSummary("\n## **Goal** here\nmore")).toBe("Goal here");
    expect(descriptionSummary("- [ ] buy milk")).toBe("[ ] buy milk");
    expect(descriptionSummary("")).toBe("");
  });
});
