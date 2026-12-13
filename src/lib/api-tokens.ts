import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "./db";
import { apiToken } from "./db/schema";
import { AppError } from "./errors";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const nameSchema = z.object({ name: z.string().trim().min(1).max(60) });

export function listApiTokens(db: AppDatabase, ownerId: string) {
  return db.select({ id: apiToken.id, name: apiToken.name, createdAt: apiToken.createdAt, lastUsedAt: apiToken.lastUsedAt })
    .from(apiToken).where(and(eq(apiToken.ownerId, ownerId), isNull(apiToken.revokedAt)))
    .orderBy(desc(apiToken.createdAt)).all();
}

/** Returns the plaintext token once; only its SHA-256 hash is stored. */
export function createApiToken(db: AppDatabase, ownerId: string, input: unknown) {
  const { name } = nameSchema.parse(input);
  const token = `relay_${randomBytes(32).toString("base64url")}`;
  const row = { id: crypto.randomUUID(), ownerId, name, tokenHash: hash(token), createdAt: new Date().toISOString() };
  db.insert(apiToken).values(row).run();
  return { id: row.id, name, createdAt: row.createdAt, lastUsedAt: null, token };
}

export function revokeApiToken(db: AppDatabase, ownerId: string, id: string) {
  const result = db.update(apiToken).set({ revokedAt: new Date().toISOString() })
    .where(and(eq(apiToken.id, id), eq(apiToken.ownerId, ownerId), isNull(apiToken.revokedAt))).run();
  if (result.changes === 0) throw new AppError(404, "Token not found.");
  return { ok: true };
}

/** Resolves an `Authorization: Bearer relay_...` header to its owner, or null. */
export function ownerFromBearer(db: AppDatabase, header: string | null) {
  const token = header?.match(/^Bearer\s+(relay_\S+)$/i)?.[1];
  if (!token) return null;
  const row = db.select({ id: apiToken.id, ownerId: apiToken.ownerId }).from(apiToken)
    .where(and(eq(apiToken.tokenHash, hash(token)), isNull(apiToken.revokedAt))).get();
  if (!row) return null;
  db.update(apiToken).set({ lastUsedAt: new Date().toISOString() }).where(eq(apiToken.id, row.id)).run();
  return row.ownerId;
}
