import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { openDatabase, type AppDatabase } from "../../src/lib/db";
import { migrateThrough } from "../support/migrations";

let db: AppDatabase | undefined;
afterEach(() => db?.$client.close());

const open = () => (db = openDatabase(join(mkdtempSync(join(tmpdir(), "relay-test-")), "test.db")));
const taskColumns = (d: AppDatabase) => (d.$client.pragma("table_info(task)") as { name: string }[]).map((c) => c.name);
const applied = (d: AppDatabase) => (d.$client.prepare("SELECT count(*) n FROM __drizzle_migrations").get() as { n: number }).n;

it("upgrades a pre-archive database that has no task.archived_at", () => {
  const d = open();
  migrateThrough(d, "0009_v3_remove_doing");
  expect(taskColumns(d)).not.toContain("archived_at");
  d.$client.prepare("INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('u1','U','u@example.test',1,0,0)").run();
  d.$client.prepare("INSERT INTO task (id, owner_id, title, created_at, updated_at) VALUES ('t1','u1','Old task','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')").run();

  migrate(d, { migrationsFolder: "./drizzle" });

  expect(taskColumns(d)).toContain("archived_at");
  expect(d.$client.prepare("SELECT title, archived_at FROM task WHERE id='t1'").get()).toEqual({ title: "Old task", archived_at: null });
  expect(d.$client.pragma("integrity_check", { simple: true })).toBe("ok");
});

it("leaves a database that already has task.archived_at untouched when migrating again", () => {
  const d = open();
  migrate(d, { migrationsFolder: "./drizzle" });
  expect(taskColumns(d)).toContain("archived_at");
  const count = applied(d);

  expect(() => migrate(d, { migrationsFolder: "./drizzle" })).not.toThrow();

  expect(applied(d)).toBe(count);
  expect(taskColumns(d).filter((c) => c === "archived_at")).toHaveLength(1);
});
