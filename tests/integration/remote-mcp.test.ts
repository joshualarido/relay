import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiToken, listApiTokens, revokeApiToken } from "../../src/lib/api-tokens";
import { apiToken } from "../../src/lib/db/schema";
import { createProject } from "../../src/lib/projects";
import { handleMcpRequest } from "../../src/mcp/http";
import { testWorkspace } from "../support/auth";

describe("remote MCP over HTTP", () => {
  let w: Awaited<ReturnType<typeof testWorkspace>>;
  beforeAll(async () => { w = await testWorkspace(); });
  afterAll(() => { w?.close(); });

  const rpc = (token: string | null, method: string, params: object = {}) => handleMcpRequest(w.db, new Request("http://relay.test/api/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }));

  it("serves Relay tools to a valid token, scoped to its owner", async () => {
    createProject(w.db, w.alice.id, { name: "Alice only", mutationId: crypto.randomUUID() });
    const { token } = createApiToken(w.db, w.bob.id, { name: "Claude Code" });
    expect(w.db.select().from(apiToken).all().some((row) => row.tokenHash.includes(token))).toBe(false);

    const tools = await (await rpc(token, "tools/list")).json();
    expect(tools.result.tools.map((t: { name: string }) => t.name)).toContain("get_today");

    const call = await (await rpc(token, "tools/call", { name: "list_projects", arguments: {} })).json();
    expect(call.result.isError).toBeFalsy();
    expect(call.result.content[0].text).not.toContain("Alice only");
    expect(listApiTokens(w.db, w.bob.id)[0]!.lastUsedAt).toBeTruthy();
  });

  it("rejects missing, wrong and revoked tokens", async () => {
    const { id, token } = createApiToken(w.db, w.alice.id, { name: "Temp" });
    expect((await rpc(null, "tools/list")).status).toBe(401);
    expect((await rpc("relay_wrong", "tools/list")).status).toBe(401);
    expect((await rpc(token, "tools/list")).status).toBe(200);
    expect(() => revokeApiToken(w.db, w.bob.id, id)).toThrow(/not found/);
    revokeApiToken(w.db, w.alice.id, id);
    expect((await rpc(token, "tools/list")).status).toBe(401);
    expect(listApiTokens(w.db, w.alice.id).map((t) => t.id)).not.toContain(id);
  });
});
