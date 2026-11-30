import { withApiParams } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { mapped, privateJson, requirePermission } from "@/lib/intelligence/http";
import { publicSignal } from "@/lib/risk/public";
import { riskService } from "@/lib/risk-server";
import { idParamSchema } from "@/lib/validation/schemas";

/** Signals of one of the caller's assessments. */
export const GET = withApiParams<{ id: string }>(async (_request, params) => {
  const user = await requireUser();
  requirePermission(user, "risk:read");
  await enforceRateLimit(`risk:read:user:${user.id}`, RULES.riskRead);

  const { id } = idParamSchema.parse(params);
  const rows = await mapped(riskService(user.id).listSignals(user.id, id));
  return privateJson({ data: rows.map(publicSignal) });
});
