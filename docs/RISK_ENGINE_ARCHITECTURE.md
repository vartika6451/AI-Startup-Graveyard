# Predictive Risk Engine: Architecture (Stage 1)

Status: design. Nothing in this document has been compiled or run against a database. The sandbox that produced it has no `node_modules`, no registry access, no Postgres and no `tsc`, `eslint`, `next build` or `prisma generate`. Only `npm test` (node:test) runs there. Baseline at the start of this stage: 165 tests, 161 pass, 0 fail, 4 skipped (the skipped tests are DB integration tests that need `TEST_DATABASE_URL`).

## 1. Discovered architecture (Feature 01)

The risk engine builds on the Startup Intelligence Engine. The relevant conventions, read from the code:

- **Pure core, injected repos.** Code under `src/lib/intelligence/**` uses relative imports with `.ts` extensions, no `@/` alias and no Prisma import, so it runs under node:test. Services take repository interfaces (`CatalogRepo`, `EventRepo`, `SourceRepo`) in their constructors.
- **Prisma adapters.** `src/lib/intelligence-server/*-repo.ts` implement those interfaces. `src/lib/intelligence-server/index.ts` is the composition root (extensionless imports, uncompiled in the sandbox). Routes import only from it.
- **Services.**
  - `StartupMatchingService.match(request, { limit, signal })` returns `{ algorithmVersion, results, candidatesConsidered, semantic, weights, disclaimer }`. Weights come from server env only and are validated by `resolveWeights`. The idea extractor is injected (production: `getIdeaBreakdown`).
  - `CompetitorService.forStartup(id, { limit, referenceYear })` returns `CompetitorEntry[] | null`. Competitors are labelled INFERRED.
  - `OutcomeService.forStartup(id)` returns `{ classification, timeline } | null`.
  - `EvidenceService.forStartup(id)` returns sources, duplicate groups, claim groups, a completeness score and a note when no source exists. `addSource` validates input and never fetches the URL.
  - `ServiceError` with codes `NOT_FOUND` and `INVALID`, mapped by `mapped()` in `src/lib/intelligence/http.ts` (NOT_FOUND becomes 404 for missing and not-owned alike).
- **Routes.** `withApi` / `withApiParams` from `src/lib/api/handler.ts`, then `assertSameOrigin` on state changing requests, `requireUser`, `requirePermission(user, "<perm>")`, `enforceRateLimit(key, RULES.<rule>)`, a schema parse of the body from `src/lib/validation/intelligence-schemas.ts` (in-repo validator, no Zod), and `privateJson` (`Cache-Control: private, no-store`). `tests/security/static-checks.test.ts` requires every route to use `withApi`, no `as any` and no `error.message` in responses.
- **AI usage.** The `AIUsage` model exists and is not yet written by matching. Embedding calls go through `GuardedProvider` and `ConcurrencyGate` (`src/lib/intelligence/guarded-provider.ts`). The risk explanation provider reuses this pattern.
- **Test helpers.** `tests/unit/intelligence-helpers.ts` provides `MemCatalog`, `rec()` and fixed user ids `U1` to `U4`. Risk tests reuse them and add in-memory repos for the new models.

## 2. Proposed data model

All tables are additive (new migration, no change to existing tables). Every user-owned row carries `userId` and every read filters by it.

| Model | Purpose | Key fields |
| --- | --- | --- |
| `RiskAssessment` | One scored run for one idea. | `id`, `userId`, `ideaName`, `ideaText` (bounded), `inputHash`, `algorithmVersion`, `configVersion`, `overallScore` (0-100), `band`, `confidence` (0-1), `completeness` (0-1), `createdAt` |
| `RiskDimensionScore` | Score per dimension. | `assessmentId`, `dimension`, `score`, `weight`, `confidence`, `known` (boolean), `basis` (`MEASURED` or `INFERRED` or `PRIOR`) |
| `RiskSignal` | A concrete finding that moved a score. | `assessmentId`, `dimension`, `code`, `direction`, `magnitude`, `label`, `origin` (`MEASURED` or `AI_GENERATED`) |
| `RiskEvidence` | Link from a signal to stored evidence. | `signalId`, `startupId` (nullable), `sourceId` (nullable), `note` |
| `RiskRecommendation` | Mitigation advice. | `assessmentId`, `dimension`, `text`, `priority`, `origin` |
| `RiskScenario` | A user "what if" with bounded input overrides. | `id`, `assessmentId`, `userId`, `name`, `overrides` (JSON, schema validated) |
| `RiskScenarioResult` | Result of re-scoring a scenario. | `scenarioId`, `overallScore`, `band`, `delta`, `dimensionScores` (JSON) |
| `RiskAssessmentHistory` | Append-only trail for trend views. | `userId`, `assessmentId`, `inputHash`, `overallScore`, `band`, `createdAt` |

Indexes: `(userId, createdAt desc)` on `RiskAssessment` and `RiskAssessmentHistory`, `(assessmentId)` on child tables. Child rows cascade on delete from `RiskAssessment`. Configuration is code (`src/lib/risk/config.ts`), set by the server, and each assessment stores a snapshot of the config it was scored with (`configSnapshot`). A scenario rescoring uses that snapshot. There is no configuration table: an earlier draft had one that nothing read or wrote, so it was removed from the schema and the migration.

## 3. Scoring methodology v1

The score is a **heuristic risk index** from 0 to 100, where higher means more risk. It is not a probability of failure and has not been validated against held out outcomes. Docs and UI must say so.

### 3.1 Dimensions and weights

| # | Dimension | Weight | Main indicators |
| --- | --- | --- | --- |
| A | Market (`MARKET`) | 15 | Size, growth, stagnant or declining market, validated demand, saturation, regulatory or economic barriers, changing needs, timing (stage and window). |
| B | Product (`PRODUCT`) | 15 | Problem genuineness, value proposition clarity, product market fit evidence, differentiation, switching likelihood, dependence on immature technology. |
| C | Business model (`BUSINESS_MODEL`) | 15 | LTV/CAC, gross margin, revenue model clarity, retention. |
| D | Competition (`COMPETITION`) | 15 | Competitor count and strength, direct and indirect competitors, substitutes, market leaders, pricing pressure, differentiation and defensibility, new entrants, incumbents. |
| E | Financial (`FINANCIAL`) | 15 | Cash runway, burn, revenue growth, profitability, funding dependency, debt, revenue concentration, CAC and LTV. Needs cash on hand and monthly burn. Without them the score is null. No financial metric is invented. |
| F | Execution (`EXECUTION`) | 10 | Team capability as a whole, hiring difficulty, operational complexity, launch timeline, scaling readiness, key person dependency, bottlenecks. No judgment about any individual founder. |
| G | Technology (`TECHNOLOGY`) | 8 | Maturity, infrastructure scalability, vendor dependency, tech debt, data security and privacy exposure, AI model dependency, IP concerns, obsolescence. |
| H | Regulatory and external (`REGULATORY`) | 7 | Industry regulation, data protection, licensing, geography, macroeconomic, supply chain and political exposure. |

Weights sum to 100. They are server configuration (`resolveConfig`), validated at load: every weight finite and non-negative, sum within a small tolerance of 100. Request bodies cannot set weights or thresholds.

Each dimension returns a score from 0 to 100 or null, a category (the band of the score, null when unscored), supporting evidence, warning signals, confidence, data completeness (share of the inputs the dimension looks at that were provided), and mitigation.

Two earlier candidates are not dimensions:

- **Historical similarity (Feature 01).** Comparable failed startups feed a `HISTORICAL_PATTERN` indicator (INFERRED, `10 * failed share`, or `5 * share` with fewer than 3 comparables) into Market, Product, Business model, Competition, Financial and Execution, and into the separate history analysis. It is added only to a dimension that is already scored from its own inputs, so history cannot turn an unknown dimension into a known one. Similarity is not causation.
- **Evidence quality.** `evidence.sourceCount` and `evidence.completeness` give an evidence quality from 0 to 1. It scales overall confidence by `0.6 + 0.4 * quality` (0.6 when not provided) and never changes a score.

Market timing is an indicator inside Market. Funding is part of Financial.

### 3.2 Overall score

`overall = sum(weight_i * score_i) / sum(weight_i)` where each `score_i` is in 0 to 100. Results are clamped and rounded to one decimal.

### 3.3 Bands (configurable heuristics)

| Score | Band |
| --- | --- |
| 0-20 | Very Low |
| 21-40 | Low |
| 41-60 | Moderate |
| 61-80 | High |
| 81-100 | Critical |

Thresholds live in configuration. They are labels for readability, not statistical cut points.

### 3.4 Missing data rule

Unknown never lowers risk. When a dimension has no usable input:

1. Its score is a **neutral-high prior** (default 60, configurable, never below 50), marked `known = false` and `basis = PRIOR`.
2. It still counts at full weight in the overall score, so ignorance cannot make an idea look safer.
3. It lowers `confidence` and `completeness`. `completeness` is the weight share of known dimensions. `confidence` is completeness scaled by the quality of the evidence behind the known dimensions.
4. The report lists each unknown dimension and what input would resolve it.

**Partial input inside a scored dimension.** A dimension that has some inputs but not all treats each absent input as unknown, and unknown is assumed worst case. Every `a.use(path, field, worst, group?)` call in a scorer declares the most points that input can add. `Acc.scored()` adds one `UNKNOWN_INPUT` indicator (INFERRED, label "unknown inputs assumed worst case") worth the sum of `worst` over absent inputs. Inputs that act together share a `group` and count once (financial `cac` and `ltv`). Property: omitting any input never gives a lower score than providing it with any value, so withholding data cannot lower risk. Supplying a favourable value does lower it, which is real information. `UNKNOWN_INPUT` never becomes a signal, and `dataCompleteness` and `confidence` fall as before. A dimension with no usable input stays unknown (null score, prior applied only at the overall level), so the score steps up when its first input arrives. Financial without `cashOnHand` or `monthlyBurn` is likewise unknown at the prior. `HISTORICAL_PATTERN` is not a user input and is exempt. See the methodology for the discontinuity and the test.

### 3.5 Measured versus AI-generated labelling

Every signal, score and recommendation carries an `origin`:

- `MEASURED`: computed deterministically from stored data or user input (counts, similarities, outcome classes, funding values).
- `INFERRED`: derived by a heuristic (for example competitor overlap, as in Feature 01).
- `AI_GENERATED`: text produced by an LLM. It is explanatory only. It cannot change any score, weight or band. When no LLM is configured, a deterministic template builds the explanation from engine output and stored evidence only, and is labelled as a template.

The UI and PDF show the label next to each item.

## 4. Feature 01 integration contract

The risk engine consumes Feature 01 services through narrow interfaces so that tests can supply fakes.

| Need | Source | Contract and caveats |
| --- | --- | --- |
| Similar startups | `StartupMatchingService.match` | Use `results` and `semantic.used`. Respect `disclaimer`. Scores are similarity, not risk. Zero candidates is "unknown", not "safe". |
| Competitors | `CompetitorService.forStartup` | Entries are INFERRED. Null means the startup does not exist. |
| Outcomes | `OutcomeService.forStartup` | `classification` and `timeline`. `UNKNOWN` outcome adds no evidence in either direction. |
| Evidence quality | `EvidenceService.forStartup` | `completeness.score`, `missing`, `note`. A startup without sources has low evidence confidence. |
| Business model | `BusinessModelService` and `classifyBusinessModel` | `UNKNOWN` type means the dimension is unknown. |

Rules:

- The engine never reads Prisma directly from pure code. It receives a `RiskInputs` object assembled by a thin orchestrator that calls the services above.
- Failure of any single upstream call degrades that dimension to unknown and records a signal. It does not fail the assessment.
- Matching and competitor calls are bounded (limit and candidate caps already exist). The orchestrator adds a per-assessment time and call budget.
- Failed-startup evidence cites stored startup ids and source ids only. No company or fact is invented.

## 5. Threat model sketch

| Threat | Vector | Mitigation |
| --- | --- | --- |
| IDOR | Reading or scoring another user's assessment, scenario or history by id. | Every repo method takes `userId` and filters on it. Not-owned returns 404, the same as missing (`mapped()`). Tests with two users. |
| SSRF | Evidence URLs or a configured LLM endpoint causing server-side fetches. | Evidence URLs are stored, never fetched (as in Feature 01 `addSource`). The optional LLM provider URL comes from server env only and is checked with `url-safety.ts`. No user-supplied URL is fetched. |
| Prompt injection | Idea text or stored evidence text steering the LLM. | The LLM has no tools and no database access. It receives engine output as data in a delimited block. Its output is explanatory text only, validated for length and stripped of markup, and cannot alter scores. The template fallback has no model at all. |
| Resource exhaustion | Large idea text, many scenarios, repeated runs, slow upstream calls. | Input length caps in the request schema, per-user rate limits (new `RULES` entries), a cap on stored scenarios per assessment, `ConcurrencyGate` around LLM calls, abort signals and a per-run budget. |
| XSS in reports | Idea text or evidence text rendered in the dashboard. | React escaping only, no `dangerouslySetInnerHTML`. Charts are inline SVG built from numbers and fixed labels. |
| PDF injection | User text breaking out of PDF string syntax. | The hand-built PDF writer escapes `\`, `(` and `)`, strips control characters, restricts to a safe character set and bounds line and page counts. |
| Mass assignment | Client sets `userId`, weights, scores or `origin`. | Schemas allow listed fields only. Server derives everything else. |
| CSRF | Cross-site POST with session cookies. | Same `assertSameOrigin` check and SameSite=Lax cookies as Feature 01. |
| Misleading output | Score read as a prediction. | Disclaimer on every response and report, band labels, visible confidence and completeness, `origin` labels. |

## 6. Verification status

- Baseline `npm test`: 165 tests, 161 pass, 0 fail, 4 skipped. Run in the sandbox for this stage.
- Type check, lint, build, Prisma client generation, migration apply and any browser or database test: not run in the sandbox. CI runs them.

## 7. Server layer (implemented, uncompiled)

Status: written without `tsc`, `eslint`, `next build`, `prisma generate` or Postgres. Only the pure code and the in-memory behavior are covered by `npm test`. The Prisma adapters (`src/lib/risk-server/*`), the nine routes under `src/app/api/risk-assessments`, `risk-signals` and `startups/[id]/risks`, and the migration `20260901000000_risk_engine` have never been compiled or run.

Differences from the design in section 2, decided while building the adapters:

- The owner column is `ownerId` (not `userId`) on every user owned table, and every adapter query filters on it. There is no admin override and no `risk:read:any` permission.
- `RiskAssessment` stores `inputSnapshot`, `resultSnapshot`, `historySnapshot` and `configSnapshot` as JSON, so a stored assessment is reproduced exactly and later config changes do not rewrite it. `RiskDimensionScore`, `RiskEvidence` and `RiskRecommendation` rows are written alongside for querying.
- `startupId` is nullable (ad-hoc ideas) and uses `ON DELETE SET NULL`. `RiskAssessmentHistory.assessmentId` also uses `SET NULL`, so the trend trail survives deleting an assessment.
- Dimension names and bands are the engine's: MARKET, PRODUCT, BUSINESS_MODEL, COMPETITION, FINANCIAL, EXECUTION, TECHNOLOGY, REGULATORY, and VERY_LOW to CRITICAL.

Routes (all: `withApi`, session user, permission, rate limit, schema validation, `privateJson`, audit on writes, 404 for not owned):

| Route | Permission | Rate rule |
| --- | --- | --- |
| GET, POST `/api/risk-assessments` | risk:read, risk:write | riskRead, riskCreate or riskCreateFree (FREE) |
| GET `/api/risk-assessments/:id` | risk:read | riskRead |
| GET `/api/risk-assessments/:id/signals` | risk:read | riskRead |
| GET, POST `/api/risk-assessments/:id/scenarios` | risk:read, risk:write | riskRead, riskScenario |
| GET `/api/risk-assessments/:id/history` | risk:read | riskRead |
| POST `/api/risk-assessments/:id/report` (application/pdf) | risk:report | riskReport |
| POST `/api/risk-assessments/:id/explain` | risk:explain | riskExplain |
| PATCH `/api/risk-signals/:id` | risk:write | riskSignalWrite |
| GET `/api/startups/:id/risks` | risk:read | riskRead |

Explanation: `src/lib/risk/explain/`. Question allowlist plus bounded free text, retrieval limited to the stored assessment, its signals and the linked startup's stored sources, a prompt that wraps untrusted text in `<<<DATA ... DATA>>>` blocks, a provider interface that is disabled unless `RISK_LLM_PROVIDER` is set, a citation and number check on model output, and a deterministic template fallback. Scores in every response are copied from the stored engine result. One `AIUsage` row is written per real model call.

Report: `src/lib/risk/report/`. A hand-built PDF 1.4 writer (text only, escaped, capped at 40 pages and 1 MB) and 12 sections.

Known limits: stated failure reasons are not passed from Feature 01 to the history analysis (they carry no source id in the current schema), and Feature 01 exposes no conflicting-outcome flag, so `featureOneHistoryProvider` never sets `failureReasons` or `conflictingOutcome`. The `SHUT_DOWN_REASON` pattern and the conflict limitation in `src/lib/risk/history.ts` are exercised only by unit tests with handmade matches and cannot occur in production until Feature 01 supplies sourced reasons and conflict data. Only the `SHUT_DOWN_CASE` pattern is produced in production. The in-memory rate limiter is per process. The explain route runs one model call per request, bounded by a concurrency gate (`RISK_LLM_MAX_CONCURRENT`, default 2). The LLM URL check is by hostname only, so a public DNS name that resolves to a private address is not caught. Use `RISK_LLM_ALLOWED_HOSTS` and an operator-controlled endpoint.

Write atomicity: `RiskAssessmentRepo.insert` stores the assessment, its history entry and its new signals in one transaction. It takes a per owner and idea advisory lock (`pg_advisory_xact_lock`), re-reads the open signal keys inside the transaction and drops duplicates, so concurrent assessments of one idea cannot create duplicate open signals. `RiskScenarioRepo.insert` takes a per assessment lock and checks the 20 scenario cap in the same transaction. Open signals are read with a status filter, not through a capped list. Because an open signal is not recreated by a later run, `listSignals` returns the signals of the assessment plus still-open signals of the same idea from earlier assessments, each with its own `assessmentId`. These adapters were never compiled or run against Postgres.
