/**
 * Embedding vector store and AIUsage helper. UNCOMPILED. The Prisma client accessor for the
 * AIUsage model is assumed to be `aIUsage` (Prisma lower-cases only the first letter).
 */
import { prisma } from "@/lib/db";
import type { EmbeddingStore } from "../intelligence/services/semantic-search";
import type { EmbeddingProvider } from "../intelligence/embedding";

export const MAX_STORED_VECTORS = 5000;

export const prismaEmbeddingStore: EmbeddingStore = {
  async listVectors(provider: Pick<EmbeddingProvider, "id" | "model" | "version">) {
    const rows = await prisma.startupEmbedding.findMany({
      where: { provider: provider.id, model: provider.model, version: provider.version, startup: { deletedAt: null } },
      select: { startupId: true, vector: true, contentHash: true },
      orderBy: { startupId: "asc" },
      take: MAX_STORED_VECTORS,
    });
    return rows.map((r: { startupId: string; vector: number[]; contentHash: string }) => ({
      startupId: r.startupId,
      vector: r.vector,
      contentHash: r.contentHash,
    }));
  },
};

/**
 * Records one call to an external embedding provider. Never stores the text or the key.
 * Failures are logged and swallowed so accounting cannot break a request.
 */
export async function recordEmbeddingUsage(userId: string | null, provider: Pick<EmbeddingProvider, "id" | "model">): Promise<void> {
  if (provider.id === "none" || provider.id === "local") return;
  try {
    await prisma.aIUsage.create({ data: { userId, provider: provider.id, model: provider.model } });
  } catch (error) {
    console.error("Failed to record AI usage", error);
  }
}
