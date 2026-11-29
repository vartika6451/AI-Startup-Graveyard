import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/errors";
import { analyzeIdea } from "@/lib/services/analytics";
import { analyzeSchema } from "@/lib/validation/schemas";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { requireUser } from "@/lib/auth/server";

export const POST = withApi(async (request) => {
  const user = await requireUser();
  await enforceRateLimit(`analyze:user:${user.id}`, RULES.analyzeUser);

  const { name, description } = analyzeSchema.parse(await readJsonBody(request));
  const analysisResult = await analyzeIdea(name, description);

  const saved = await prisma.startupAnalysis.create({
    data: {
      startupIdea: `${name}: ${description}`,
      // JSON round trip yields a plain JSON value that satisfies Prisma's input type.
      analysisResult: JSON.parse(JSON.stringify(analysisResult)) as Prisma.InputJsonValue,
      userId: user.id,
    },
  });

  return Response.json({
    ...analysisResult,
    savedId: saved.id,
    createdAt: saved.createdAt,
  });
});
