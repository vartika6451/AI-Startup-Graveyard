import { withApiParams } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit, clientIp } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { writeAudit } from "@/lib/audit";
import { assertSameOrigin, mapped, requirePermission } from "@/lib/intelligence/http";
import { buildRoadmap } from "@/lib/risk/recommendations";
import { buildPdf } from "@/lib/risk/report/pdf";
import { buildReport } from "@/lib/risk/report/sections";
import { riskConfig, riskService } from "@/lib/risk-server";
import { idParamSchema } from "@/lib/validation/schemas";

/**
 * Generates a PDF from the caller's stored assessment. The file name is fixed, never taken
 * from user text. The PDF writer escapes all text. No model is called.
 */
export const POST = withApiParams<{ id: string }>(async (request, params) => {
  assertSameOrigin(request);
  const user = await requireUser();
  requirePermission(user, "risk:report");
  await enforceRateLimit(`risk:report:user:${user.id}`, RULES.riskReport);

  const { id } = idParamSchema.parse(params);
  const service = riskService(user.id);
  const assessment = await mapped(service.get(user.id, id));
  const [signals, scenarios] = await Promise.all([mapped(service.listSignals(user.id, id)), mapped(service.listScenarios(user.id, id))]);
  const pdf = buildPdf(buildReport({ assessment, signals, scenarios, roadmap: buildRoadmap(assessment.result, riskConfig()), generatedAt: new Date().toISOString() }));
  await writeAudit({ userId: user.id, action: "risk.report.create", targetType: "RiskAssessment", targetId: id, ip: clientIp(request) });
  return new Response(pdf as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="risk-report.pdf"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
