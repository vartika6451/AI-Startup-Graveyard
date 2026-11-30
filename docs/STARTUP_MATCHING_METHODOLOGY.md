# Startup Matching Methodology (algorithm version v1)

**The weights below are a judgment call. They are not scientifically validated, not fitted to data and not benchmarked.** The logic is unit tested for determinism and for the properties listed here. It has not been evaluated for usefulness against real users or a labelled dataset.

## What a score means

A score measures overlap between the submitted idea text and the stored description of a startup. It does not predict whether the idea will succeed or fail and it does not explain why another company failed. Every result carries this disclaimer.

## Pipeline

1. **Normalise** (`normalize.ts`): Unicode NFKC, strip control and zero width characters, strip HTML tags and script or style blocks, lowercase, collapse whitespace, drop stop words, light suffix stemming, truncate to 5000 characters. The output is used only as in-memory tokens. It is never placed in SQL or in a prompt.
2. **Extract characteristics**: the existing keyword heuristic `getIdeaBreakdown` (industry, audience, business model, revenue model, technology). Values `unknown`, `general`, `n/a`, `none` and blanks are treated as missing. No model is called.
3. **Retrieve candidates**: full text matches (up to 200) plus, if an embedding provider and stored vectors exist, the top semantic hits. Filters from the request are applied again in code.
4. **Score each candidate** per dimension, then combine.
5. **Rank** by `score`, ties broken deterministically, return the top N (default 10).

## Dimensions and default weights

| Dimension | Weight | Comparison |
|---|---|---|
| problem | 0.20 | token Jaccard, averaged with embedding cosine when both vectors exist |
| solution | 0.20 | same. Usually unavailable, see below |
| customerSegment | 0.15 | token Jaccard |
| industry | 0.10 | Jaccard over mapped taxonomy values. `OTHER` and `UNKNOWN` never match |
| businessModel | 0.15 | Jaccard over classified model types, token Jaccard if a side has no classifiable type |
| revenueModel | 0.10 | token Jaccard |
| technology | 0.05 | token Jaccard |
| geography | 0.05 | exact normalised match, else token Jaccard |

Weights must be finite, non negative and sum to 1 (tolerance 1e-6). They come from code defaults or the server env variable `MATCHING_WEIGHTS_JSON`. They are not part of any request schema, and a test checks that body keys such as `weights` are stripped. An invalid env value makes the matching request fail with a logged 500 rather than silently falling back to defaults.

## Missing data

The schema has no separate problem or solution columns. The stored `description` is used as the problem text and the solution dimension is unavailable unless a record carries one. So in practice up to 20 percent of the weighting is unavailable for every stored startup, and other fields (audience, revenue model, country, technology) are empty for the seed rows until curated.

- A dimension with no data on either side has `score = null`. It adds nothing and is listed in `missingDimensions`.
- `total` is the weighted mean over available dimensions (weights renormalised).
- `coverage` is the sum of the available weights (0 to 1).
- `score = total * coverage`. Ranking and thresholds use `score`, so a missing dimension can never raise it, and a candidate matched on one thin dimension cannot outrank a candidate matched on many.

## Confidence

- `high`: coverage at least 0.7 and at least one source and verification status `VERIFIED` or `PARTIALLY_VERIFIED`.
- `medium`: coverage at least 0.4 (or coverage 0.7 or more without verified sources). Downgraded from high when `DISPUTED`.
- `low`: otherwise.

Confidence reflects how much was compared and whether sources exist. It is not a probability.

## Explanations

Explanation lines are generated from matched dimension facts only (shared terms, similarity percentages, missing dimensions, coverage). No free text from a model is included. Lines never contain raw markup because they are built from normalised tokens.

## Embeddings

Cosine similarity is clamped to 0 or more and averaged with the lexical value for problem and solution only. When embeddings are unavailable for any reason (provider none, error, timeout, busy, no stored vectors, dimension mismatch) scoring is lexical and the response says `semantic.used=false` with the reason.

## Business model classification

Rule based keyword signals over 13 types (SAAS, MARKETPLACE, SUBSCRIPTION, ADVERTISING, TRANSACTION_FEE, FREEMIUM, HARDWARE, ECOMMERCE, ON_DEMAND, API_PLATFORM, LICENSING, SERVICES, ENTERPRISE_SALES), `HYBRID` when several strong signals appear, `UNKNOWN` with no signal. The 13 were chosen by the implementer because the task did not list them. A stored `businessModelType` overrides the rules. A label describes a model. It is never presented as a cause of an outcome.

## Competitors

Rules (`competitors.ts`, threshold 0.25 on token Jaccard of problem, solution and customer segment): HISTORICAL (problem and solution overlap, outcome SHUT_DOWN or PIVOTED), EMERGING (overlap and founded within 2 years of the reference year, outcome ACTIVE or UNKNOWN), DIRECT (overlap and compatible customers), INDIRECT (same problem, different solution), SUBSTITUTE (same solution and customers, different problem), ADJACENT (same specific industry and overlapping customers without problem or solution overlap). Same broad industry alone yields no relationship. Each entry has a reason string and a basis: `FACT` when the source data lists it, otherwise `INFERRED`. All current results are `INFERRED` because no competitor list is stored.

## Outcome

A startup is labelled `SHUT_DOWN` only with an event or source that says so. Acquired is not failed. An inactive website alone is `UNKNOWN`. A product shutdown does not change the company outcome. The legacy `status` text is mapped strictly at runtime (a bare "Failed" stays `UNKNOWN`). The SQL backfill maps only Acquired and Active. "Failed" and "Successful" are left `UNKNOWN` in SQL. The row mapper also treats a stored `SHUT_DOWN` with no attached source as `UNKNOWN`, so an unsourced shutdown is never shown. "Successful" resolves to `ACTIVE` at runtime through the legacy mapping.

## Version policy

`MATCHING_ALGORITHM_VERSION` is `v1` and is returned with every result. Any change to weights, normalisation, a comparison formula, a threshold or a confidence rule must bump the version and be noted here, so saved outputs can be interpreted. Stored embeddings are keyed by provider, model and version, and a content hash detects stale vectors.

## Not done

No offline evaluation, no relevance judgments, no calibration of weights or thresholds, no multilingual handling beyond NFKC, no synonym handling in lexical mode.
