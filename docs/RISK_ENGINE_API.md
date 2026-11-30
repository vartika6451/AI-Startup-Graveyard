# Predictive Risk Engine: API

Status: written, not compiled, not run against a database. See [RISK_ENGINE_REPORT.md](RISK_ENGINE_REPORT.md) for what was and was not verified.

All routes need a session cookie. Responses are `Cache-Control: private, no-store`. Errors use the standard envelope `{ "error": { "code", "message", "requestId" } }`. A resource owned by someone else returns 404, the same as a missing one. POST and PATCH check the `Origin` header. Scores in every response come from the deterministic engine only. Request bodies cannot set an owner, weights, thresholds, scores or origins; unknown keys are stripped by the schema.

| Method and path | Permission | Rate rule (per user, per minute) | Purpose |
| --- | --- | --- | --- |
| GET `/api/risk-assessments?page&pageSize&startupId` | risk:read | riskRead 120 | List own assessments, newest first (pageSize up to 20, page up to 5). |
| POST `/api/risk-assessments` | risk:write | riskCreate 10, FREE role riskCreateFree 3 | Score an idea. Body `{ "input": RiskInput, "startupId"?: uuid }`. Returns 201 `{ assessment, signals }`. |
| GET `/api/risk-assessments/:id` | risk:read | riskRead | One assessment with result, history analysis and roadmap. |
| GET `/api/risk-assessments/:id/signals` | risk:read | riskRead | Signals of the assessment, plus still-open signals of earlier assessments of the same idea (each keeps its own `assessmentId`). |
| GET `/api/risk-assessments/:id/history?limit` | risk:read | riskRead | Score trend over assessments of the same idea (limit 1 to 50). Not a forecast. |
| GET `/api/risk-assessments/:id/scenarios` | risk:read | riskRead | Stored what-if runs. |
| POST `/api/risk-assessments/:id/scenarios` | risk:write | riskScenario 20 | Run a what-if. Body `{ "kind", "amount" }`. At most 20 per assessment. The stored assessment is unchanged. |
| POST `/api/risk-assessments/:id/explain` | risk:explain | riskExplain 10 | Body `{ "question", "text"? }`. `question` is one of the allowlisted ids, `text` only for `FREE_TEXT` (500 characters). |
| POST `/api/risk-assessments/:id/report` | risk:report | riskReport 10 | Returns `application/pdf` with a fixed file name `risk-report.pdf`. |
| PATCH `/api/risk-signals/:id` | risk:write | riskSignalWrite 60 | Body `{ "status" }`. Only allowed transitions are accepted. |
| GET `/api/startups/:id/risks` | risk:read | riskRead | Newest own assessment linked to a catalogue startup, or `assessment: null`. |

Permissions by role are in the matrix in [ARCHITECTURE.md](ARCHITECTURE.md). FREE has `risk:read` and `risk:write`. `risk:explain` and `risk:report` start at the PRO role.

## Input

`input` is validated field by field by `validateRiskInput` (`src/lib/risk/input.ts`). Required: `ideaName` (1 to 200 characters) and `ideaText` (1 to 5000). Optional sections: `market`, `product`, `businessModel`, `competition`, `financial`, `execution`, `technology`, `regulatory`, `similarity`, `evidence`. Every measured field is `{ "value": ..., "source": "MEASURED" | "USER_PROVIDED" | "AI_GENERATED" | "HISTORICAL" }`. Absence means unknown, never zero. Unknown keys are rejected. The body limit is 64 KB.

## Assessment response (abridged)

```json
{
  "id": "uuid", "ideaName": "...", "createdAt": "ISO date",
  "result": {
    "overallScore": 0, "band": "VERY_LOW|LOW|MODERATE|HIGH|CRITICAL",
    "confidence": 0, "completeness": 0,
    "dimensions": [{ "dimension": "MARKET", "score": null, "status": "SCORED|INSUFFICIENT_DATA",
      "effectiveScore": 0, "known": true, "category": "LOW", "confidence": 0, "dataCompleteness": 0,
      "indicators": [{ "code", "label", "points", "origin": "MEASURED|INFERRED|AI_GENERATED" }],
      "evidence": [{ "note", "sourceUrl" }], "warnings": [], "mitigation": [], "missingInputs": [] }],
    "unknownDimensions": [], "disclaimer": "..."
  },
  "history": { "comparableCount", "failedCount", "patterns", "limitations", "conflicts", "empty" },
  "roadmap": [{ "phase": "NOW|NEXT|LATER", "dimension", "text", "priority", "origin" }]
}
```

The shape above is the shape the dashboard types in `src/app/dashboard/risk/api.ts` expect. Owner ids and input hashes are never returned (`src/lib/risk/public.ts`).

## Scenarios

`kind` is one of FUNDING_CUT, CAC_INCREASE, RETENTION_DROP, COMPETITOR_ENTRY, LAUNCH_DELAY, NEW_COUNTRY, PRICE_CUT. `amount` is bounded per kind (for example FUNDING_CUT 0 to 100 percent, LAUNCH_DELAY 1 to 60 months). Every result has `hypothetical: true`. A scenario that needs an input the assessment lacks is returned with `refused: true`, a reason and the missing inputs. No value is invented to run it.

## Explain

Questions: WHY_SCORE, TOP_RISKS, EVIDENCE, REDUCE_RISK, MISSING_DATA, SIMILAR_FAILURES, CONFIDENCE, FIRST_STEPS, FREE_TEXT. The response has `mode` (`TEMPLATE` or `LLM`), `engine` (the stored score, band, confidence and completeness), `statements` (each labelled `GENERATED` or `HISTORICAL_FACT` with `evidenceIds`), `evidence` (the citations), `droppedClaims` and a disclaimer. The model is off by default (`RISK_LLM_PROVIDER="none"`). See [RISK_ENGINE_SECURITY.md](RISK_ENGINE_SECURITY.md).

## Signal statuses

NEW to ACKNOWLEDGED, INVESTIGATING or DISMISSED. ACKNOWLEDGED to INVESTIGATING, RESOLVED or DISMISSED. INVESTIGATING to RESOLVED or DISMISSED. RESOLVED and DISMISSED are final. The update is compare-and-set, so a concurrent change returns an error instead of overwriting.
