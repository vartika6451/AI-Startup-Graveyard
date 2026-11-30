/**
 * UNCOMPILED: written without a generated Prisma client. Field names mirror prisma/schema.prisma.
 * Only the fields the intelligence services need are selected.
 */
export const STARTUP_SELECT = {
  id: true,
  name: true,
  description: true,
  industry: true,
  businessModel: true,
  status: true,
  fundingRaised: true,
  foundedYear: true,
  closedYear: true,
  website: true,
  country: true,
  targetAudience: true,
  revenueModel: true,
  businessModelType: true,
  fundingStage: true,
  outcome: true,
  verificationStatus: true,
  technologies: true,
  aliases: { select: { alias: true }, take: 10 },
  sources: { select: { id: true, url: true }, take: 5 },
  _count: { select: { sources: true } },
} as const;

export const MAX_IDS = 100;
export const MAX_TERMS = 30;
export const MAX_TERM_LENGTH = 50;
