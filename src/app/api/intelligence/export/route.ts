import { withApi } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/server";
import { enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { mapped, queryObject, requirePermission } from "@/lib/intelligence/http";
import { comparisonService } from "@/lib/intelligence-server";
import { toCsv } from "@/lib/intelligence/services/comparison-service";
import { exportQuerySchema } from "@/lib/validation/intelligence-schemas";

/**
 * CSV export of one of the caller's saved comparisons. Cells that could be read as formulas
 * are neutralised by toCsv. PDF is not supported.
 */
export const GET = withApi(async (request) => {
  const user = await requireUser();
  requirePermission(user, "intelligence:compare:own");
  await enforceRateLimit(`intel:export:user:${user.id}`, RULES.intelExport);

  const { comparisonId } = exportQuerySchema.parse(queryObject(request.url));
  const { result } = await mapped(comparisonService().get(user.id, comparisonId));
  return new Response(toCsv(result), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="startup-comparison.csv"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
