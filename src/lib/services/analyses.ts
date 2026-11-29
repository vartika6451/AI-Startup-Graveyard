import { errors } from "../api/errors.ts";
import type { AuthUser } from "../auth/rbac.ts";

export interface AnalysisRow {
  id: string;
  startupIdea: string;
  analysisResult: unknown;
  createdAt: Date;
  userId: string | null;
}

/** Persistence boundary so ownership logic can be tested without a database. */
export interface AnalysisRepo {
  listByUser(userId: string): Promise<AnalysisRow[]>;
  findByIdAndUser(id: string, userId: string): Promise<AnalysisRow | null>;
  /** Soft-deletes only a live row owned by userId. Returns whether a row changed. */
  softDeleteOwned(id: string, userId: string, now: Date): Promise<boolean>;
}

export function listAnalyses(repo: AnalysisRepo, user: AuthUser): Promise<AnalysisRow[]> {
  return repo.listByUser(user.id);
}

/** Other users' analyses are reported as 404 so their existence is not revealed. */
export async function getAnalysis(repo: AnalysisRepo, user: AuthUser, id: string): Promise<AnalysisRow> {
  const row = await repo.findByIdAndUser(id, user.id);
  if (!row) throw errors.notFound();
  return row;
}

export async function deleteAnalysis(repo: AnalysisRepo, user: AuthUser, id: string, now: Date = new Date()): Promise<void> {
  const changed = await repo.softDeleteOwned(id, user.id, now);
  if (!changed) throw errors.notFound();
}
