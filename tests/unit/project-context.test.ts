import { describe, expect, it } from "vitest";
import { PROJECT_CONTEXT_MAX_CHARS, projectContext } from "../../src/lib/projectContext";

describe("projectContext", () => {
  it("flags blank and very short descriptions as empty", () => {
    expect(projectContext("")).toEqual({ context: "", contextEmpty: true });
    expect(projectContext(null)).toEqual({ context: "", contextEmpty: true });
    expect(projectContext("   tbd   ")).toEqual({ context: "tbd", contextEmpty: true });
    expect(projectContext("Client: Acme, ship by Q1").contextEmpty).toBe(false);
  });

  it("keeps short context whole and cuts long context on a word boundary", () => {
    expect(projectContext("**Goal:** launch the site").context).toBe("**Goal:** launch the site");
    const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(" ");
    const { context, contextEmpty } = projectContext(long);
    expect(contextEmpty).toBe(false);
    expect(context.length).toBeLessThanOrEqual(PROJECT_CONTEXT_MAX_CHARS);
    expect(context.endsWith("…")).toBe(true);
    expect(long.startsWith(context.slice(0, -1))).toBe(true);
    expect(long[context.length - 1]).toBe(" "); // the cut lands right before a space
  });

  it("hard-cuts a single huge word", () => {
    const { context } = projectContext("x".repeat(2000));
    expect(context).toHaveLength(PROJECT_CONTEXT_MAX_CHARS);
    expect(context.endsWith("…")).toBe(true);
  });
});
