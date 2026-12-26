import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createApiToken } from "../../src/lib/api-tokens";
import { handleMcpRequest } from "../../src/mcp/http";
import { createRelayMcpServer } from "../../src/mcp/server";
import { testWorkspace } from "../support/auth";

const TODAY = "2026-12-25"; // Friday in Jakarta, still the 24th in UTC
const daily = { frequency: "daily", interval: 1 }, mwf = { frequency: "weekly", interval: 1, weekdays: [1, 3, 5] };

describe("habit tools over MCP", () => {
  let w: Awaited<ReturnType<typeof testWorkspace>>;
  let alice: Client, bob: Client;

  async function connect(ownerId: string) {
    const client = new Client({ name: "relay-test-client", version: "0.1.0" });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await Promise.all([createRelayMcpServer({ db: w.db, resolveOwnerId: () => ownerId }).connect(serverSide), client.connect(clientSide)]);
    return client;
  }
  async function raw(client: Client, name: string, args: object = {}) {
    const result = await client.callTool({ name, arguments: { ...args } });
    return { isError: Boolean(result.isError), text: (result.content as { text: string }[])[0]!.text };
  }
  async function call(name: string, args: object = {}) {
    const { isError, text } = await raw(alice, name, args);
    if (isError) throw new Error(text);
    return JSON.parse(text);
  }
  async function refused(message: RegExp, name: string, args: object, client = alice) {
    const { isError, text } = await raw(client, name, args);
    expect(isError, text).toBe(true);
    expect(text).toMatch(message);
  }
  const only = async (args: object = {}) => (await call("list_habits", args)).habits[0];

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T18:30:00Z") });
    w = await testWorkspace();
    [alice, bob] = await Promise.all([connect(w.alice.id), connect(w.bob.id)]);
  });
  afterEach(async () => { await Promise.all([alice?.close(), bob?.close()]); w?.close(); vi.useRealTimers(); });

  it("creates from today in the user's timezone and lists schedule, streaks and recent days", async () => {
    await call("create_habit", { name: "Read", recurrenceRule: daily });
    expect(await only()).toMatchObject({ name: "Read", startDate: TODAY, revision: 1, dueToday: true, doneToday: false, scheduleSummary: "Daily", missedDays: [] });

    const gym = await call("create_habit", { name: "Gym", startDate: "2026-12-01", recurrenceRule: mwf });
    for (const date of ["2026-12-02", "2026-12-04", "2026-12-07", "2026-12-21", "2026-12-23"]) await call("set_habit_done", { id: gym.id, date });
    const listed = await call("list_habits");
    expect(listed).toMatchObject({ today: TODAY, from: "2026-12-12", to: TODAY });
    expect(listed.habits[1]).toMatchObject({
      streak: { current: 2, best: 3 }, keptDays: ["2026-12-21", "2026-12-23"], missedDays: ["2026-12-14", "2026-12-16", "2026-12-18"],
    });
    expect((await call("list_habits", { from: "2026-12-01", to: "2026-12-05" })).habits[1]).toMatchObject({ keptDays: ["2026-12-02", "2026-12-04"], missedDays: [] });
    expect((await call("list_habits", { from: "2026-12-25", to: "2027-01-05" })).to).toBe(TODAY);
    await refused(/on or before/, "list_habits", { from: "2026-12-26" });
    await refused(/366 days/, "list_habits", { from: "2025-12-24" });
    expect((await call("list_habits", { from: "2025-12-25" })).habits).toHaveLength(2);
  });

  it("ticks today by default, corrects past days and refuses future or unscheduled ones", async () => {
    const { id } = await call("create_habit", { name: "Gym", startDate: "2026-12-21", recurrenceRule: mwf });
    await call("set_habit_done", { id, date: "2026-12-23" });
    expect(await call("set_habit_done", { id })).toEqual({ habitId: id, date: TODAY, done: true });
    expect(await only()).toMatchObject({ doneToday: true, streak: { current: 2, best: 2 } });
    expect((await call("get_today")).habits).toEqual([{ id, name: "Gym", done: true, streakBefore: 1 }]);
    await call("set_habit_done", { id, done: false });
    expect(await only()).toMatchObject({ doneToday: false, streak: { current: 1, best: 1 }, missedDays: ["2026-12-21"] });
    await refused(/today or a past day/, "set_habit_done", { id, date: "2026-12-28" });
    await refused(/not scheduled/, "set_habit_done", { id, date: "2026-12-24" });
  });

  it("leaves ticks out of the activity log, and both tool descriptions say so", async () => {
    const { id } = await call("create_habit", { name: "Read", recurrenceRule: daily });
    vi.setSystemTime(new Date("2026-12-24T18:31:00Z"));
    const project = await call("create_project", { name: "Unrelated" });
    await call("set_habit_done", { id });
    expect(await call("undo_last_action")).toMatchObject({ entityType: "project", entityId: project.id });
    expect((await only()).doneToday).toBe(true);
    const { tools } = await alice.listTools();
    const about = (name: string) => tools.find((t) => t.name === name)!.description;
    expect(about("set_habit_done")).toMatch(/never use undo_last_action.*done=false/);
    expect(about("undo_last_action")).toMatch(/set_habit_done/);
    expect(about("get_today")).toMatch(/`habits`.*streakBefore/);
  });

  it("edits from today on, rejects stale revisions, archives and restores", async () => {
    const { id } = await call("create_habit", { name: "Read", startDate: "2026-12-23", recurrenceRule: daily });
    const edited = await call("update_habit", { id, expectedRevision: 1, name: "Read more", recurrenceRule: { frequency: "weekly", interval: 1, weekdays: [0] } });
    expect(edited.revision).toBe(2);
    expect(await only()).toMatchObject({ name: "Read more", dueToday: false, missedDays: ["2026-12-23", "2026-12-24"] });
    await refused(/changed/, "update_habit", { id, expectedRevision: 1, name: "Stale" });
    await refused(/today or later/, "update_habit", { id, startDate: "2026-12-20" });
    await refused(/changed/, "archive_habit", { id, expectedRevision: 1 });

    await call("archive_habit", { id });
    expect((await call("list_habits")).habits).toEqual([]);
    expect(await only({ includeArchived: true })).toMatchObject({ id, archivedAt: expect.any(String), dueToday: false });
    await refused(/Restore this habit/, "update_habit", { id, name: "Nope" });
    await call("archive_habit", { id, archived: false });
    expect(await only()).toMatchObject({ id, archivedAt: null });
  });

  it("previews a delete without deleting, then Undo brings the ticks back", async () => {
    const { id } = await call("create_habit", { name: "Read", recurrenceRule: daily });
    await call("set_habit_done", { id });
    const { preview } = await call("delete_habit", { id, dryRun: true });
    expect(preview.records).toEqual([{ entityType: "habit", id, revision: 1, label: "Read" }]);
    expect((await call("list_habits")).habits).toHaveLength(1);
    await refused(/does not match this habit/, "delete_habit", { id: "other", preview });
    const { operationId } = await call("delete_habit", { id, preview });
    expect((await call("list_habits", { includeArchived: true })).habits).toEqual([]);
    await call("undo_last_action", { operationId });
    expect(await only()).toMatchObject({ id, doneToday: true, keptDays: [TODAY] });
  });

  it("refuses another owner's habit in every tool, locally and over HTTP", async () => {
    const { id } = await call("create_habit", { name: "Private", recurrenceRule: daily });
    const { token } = createApiToken(w.db, w.bob.id, { name: "Agent" });
    const remote = async (name: string, args: object) => {
      const response = await handleMcpRequest(w.db, new Request("http://relay.test/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      }));
      return (await response.json()).result as { isError?: boolean; content: { text: string }[] };
    };
    for (const [name, args] of [
      ["update_habit", { id, name: "Mine" }], ["update_habit", { id, expectedRevision: 1, name: "Mine" }], ["archive_habit", { id }],
      ["delete_habit", { id, dryRun: true }], ["delete_habit", { id }], ["set_habit_done", { id }], ["set_habit_done", { id, done: false }],
    ] as const) {
      await refused(/Habit not found/, name, args, bob);
      const result = await remote(name, args);
      expect(result.isError).toBe(true);
      expect(result.content[0]!.text).toMatch(/Habit not found/);
    }
    expect(JSON.parse((await raw(bob, "list_habits")).text).habits).toEqual([]);
    expect((await remote("create_habit", { name: "Bob's", recurrenceRule: daily })).isError).toBeFalsy();
    expect(JSON.parse((await remote("list_habits", {})).content[0]!.text).habits).toMatchObject([{ name: "Bob's" }]);
    expect((await call("list_habits")).habits).toMatchObject([{ name: "Private", revision: 1, doneToday: false }]);
  });
});
