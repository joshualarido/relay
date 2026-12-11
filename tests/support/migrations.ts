import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import type { AppDatabase } from "../../src/lib/db";
import journal from "../../drizzle/meta/_journal.json";

const migrationsFolder = "./drizzle";

function indexOf(tag: string) {
  const i = journal.entries.findIndex((e) => e.tag === tag);
  if (i < 0) throw new Error(`Unknown migration tag ${tag}`);
  return i;
}

/** Runs Drizzle's own migrator against a copy of the folder that ends at entry `last`. */
function migrateFolderThrough(db: AppDatabase, last: number) {
  const folder = mkdtempSync(join(tmpdir(), "relay-test-migrations-"));
  mkdirSync(join(folder, "meta"));
  const entries = journal.entries.slice(0, last + 1);
  writeFileSync(join(folder, "meta", "_journal.json"), JSON.stringify({ ...journal, entries }));
  for (const e of entries) copyFileSync(join(migrationsFolder, `${e.tag}.sql`), join(folder, `${e.tag}.sql`));
  migrate(db, { migrationsFolder: folder });
}

/** Applies migrations only up to and including `tag`, like an older Relay install. */
export function migrateThrough(db: AppDatabase, tag: string) {
  migrateFolderThrough(db, indexOf(tag));
}

/**
 * Replays the migrations from `fromTag` through `throughTag` on a database whose
 * fixture has been rewritten to the state just before `fromTag`.
 *
 * Fixtures only undo the schema and data that the replayed migrations change.
 * Columns added by later migrations stay in place, so those later migrations
 * are recorded as applied instead of being re-run (their DDL would fail on the
 * columns that already exist). A final full `migrate` must find nothing pending.
 */
export function replayMigrations(db: AppDatabase, fromTag: string, throughTag = fromTag) {
  const from = indexOf(fromTag);
  const through = indexOf(throughTag);
  if (through < from) throw new Error(`${throughTag} comes before ${fromTag}`);
  const sql = db.$client;
  sql.prepare("DELETE FROM __drizzle_migrations WHERE created_at >= ?").run(journal.entries[from].when);
  migrateFolderThrough(db, through);
  const record = sql.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
  for (const later of readMigrationFiles({ migrationsFolder }).slice(through + 1)) record.run(later.hash, later.folderMillis);
  migrate(db, { migrationsFolder });
}
