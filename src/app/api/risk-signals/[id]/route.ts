import { withApiParams } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/errors";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit, clientIp } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { writeAudit } from "@/lib/audit";
import { assertSameOrigin, mapped, privateJson, requirePermission } from "@/lib/intelligence/http";
import { publicSignal } from "@/lib/risk/public";
import { riskService } from "@/lib/risk-server";
import { RISK_BODY_MAX_BYTES, signalPatchSchema } from "@/lib/validation/risk-schemas";
import { idParamSchema } from "@/lib/validation/schemas";

/** Changes the status of one of the caller's signals. Only allowed transitions are accepted. */
export const PATCH = withApiParams<{ id: string }>(async (request, params) => {
  assertSameOrigin(request);
  const user = await requireUser();
  requirePermission(user, "risk:write");
  await enforceRateLimit(`risk:signal:user:${user.id}`, RULES.riskSignalWrite);

  const { id } = idParamSchema.parse(params);
  const { status } = signalPatchSchema.parse(await readJsonBody(request, RISK_BODY_MAX_BYTES));
  const updated = await mapped(riskService(user.id).transitionSignal(user.id, id, status));
  await writeAudit({ userId: user.id, action: "risk.signal.update", targetType: "RiskSignal", targetId: id, metadata: { status }, ip: clientIp(request) });
  return privateJson(publicSignal(updated));
});
