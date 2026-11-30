import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { requirePermission, privateJson, queryObject } from "@/lib/intelligence/http";
import { startupsListQuerySchema } from "@/lib/validation/intelligence-schemas";

const ORDER: Record<string, Prisma.StartupOrderByWithRelationInput> = {
  funding_desc: { fundingRaised: "desc" },
  funding_asc: { fundingRaised: "asc" },
  name_asc: { name: "asc" },
  name_desc: { name: "desc" },
  founded_desc: { foundedYear: "desc" },
  founded_asc: { foundedYear: "asc" },
};

/**
 * Paginated list. Response: { data, page, pageSize, total, totalPages }. Each item keeps the
 * fields the previous unpaginated response had (including failureReasons and lessonsLearned).
 */
export const GET = withApi(async (request) => {
  const user = await requireUser();
  requirePermission(user, "startups:read");
  await enforceRateLimit(`startups:list:user:${user.id}`, RULES.startupsList);

  const { search, status, industry, sort, page, pageSize } = startupsListQuerySchema.parse(queryObject(request.url));

  const where: Prisma.StartupWhereInput = { deletedAt: null };
  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { description: { contains: search, mode: "insensitive" } },
    ];
  }
  if (status) where.status = status;
  if (industry) where.industry = industry;

  const [total, data] = await Promise.all([
    prisma.startup.count({ where }),
    prisma.startup.findMany({
      where,
      include: { failureReasons: true, lessonsLearned: true },
      orderBy: [ORDER[sort], { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return privateJson({ data, page, pageSize, total, totalPages: Math.ceil(total / pageSize) });
});
