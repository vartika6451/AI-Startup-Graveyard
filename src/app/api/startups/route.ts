import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/server";
import { startupsQuerySchema } from "@/lib/validation/schemas";

export const GET = withApi(async (request) => {
  await requireUser();

  const params = new URL(request.url).searchParams;
  const { search, status, industry } = startupsQuerySchema.parse({
    search: params.get("search") ?? undefined,
    status: params.get("status") ?? undefined,
    industry: params.get("industry") ?? undefined,
  });

  const where: Prisma.StartupWhereInput = { deletedAt: null };
  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { description: { contains: search, mode: "insensitive" } },
    ];
  }
  if (status) where.status = status;
  if (industry) where.industry = industry;

  const startups = await prisma.startup.findMany({
    where,
    include: { failureReasons: true, lessonsLearned: true },
    orderBy: { fundingRaised: "desc" },
  });

  return Response.json(startups);
});
