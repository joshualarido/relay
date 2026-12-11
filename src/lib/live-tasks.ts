/**
 * Live records: neither deleted nor archived. Archived tasks only belong in the Archives view,
 * so every count, list, progress figure and capacity figure should start from these helpers.
 */
export type Archivable = { deletedAt?: string | null; archivedAt?: string | null };

export const isLive = (record: Archivable) => !record.deletedAt && !record.archivedAt;

export function liveTasks<T extends Archivable>(tasks: readonly T[]): T[] {
  return tasks.filter(isLive);
}
