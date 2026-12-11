import type { Project } from "./db/schema";

/** Longest context excerpt the planning tools return per project. */
export const PROJECT_CONTEXT_MAX_CHARS = 600;
/** A description shorter than this (after trimming) counts as no context. */
export const PROJECT_CONTEXT_MIN_CHARS = 20;

export type ProjectContext = { context: string; contextEmpty: boolean };

/** A project's Context (its Markdown description) as an agent-sized excerpt, cut on a word boundary. */
export function projectContext(description: string | null | undefined): ProjectContext {
  const text = (description ?? "").trim();
  return { context: excerpt(text, PROJECT_CONTEXT_MAX_CHARS), contextEmpty: text.length < PROJECT_CONTEXT_MIN_CHARS };
}

function excerpt(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.search(/\s\S*$/);
  // Fall back to a hard cut when there is no usable word boundary (one huge word or URL).
  const head = lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut;
  return `${head.trimEnd()}…`;
}

export type ProjectContextEntry = { name: string; status: Project["status"] } & ProjectContext;

/** One context entry per referenced project, keyed by id, so tasks can reference projects without repeating context. */
export function projectContextMap(
  projects: readonly Project[],
  ids: Iterable<string | null | undefined>,
): Record<string, ProjectContextEntry> {
  const wanted = new Set<string>();
  for (const id of ids) if (id) wanted.add(id);
  const map: Record<string, ProjectContextEntry> = {};
  for (const p of projects) {
    if (wanted.has(p.id)) map[p.id] = { name: p.name, status: p.status, ...projectContext(p.description) };
  }
  return map;
}
