# Predictive Risk Engine: Methodology (risk-v1)

The score is a heuristic risk index from 0 to 100. Higher means more risk. It is not a probability of failure. It has not been validated or calibrated against held out outcomes (`src/lib/risk/calibration.ts` defines only the interface a future calibration job would use, and reports `calibrated: false`). The full design is in [RISK_ENGINE_ARCHITECTURE.md](RISK_ENGINE_ARCHITECTURE.md) section 3. This page summarises what the code does.

## Dimensions and weights

Configuration is `DEFAULT_RISK_CONFIG` in `src/lib/risk/config.ts`. Weights sum to 100.

| Dimension | Weight | Scorer |
| --- | --- | --- |
| Market | 15 | `src/lib/risk/dimensions/market.ts` |
| Product | 15 | `product.ts` |
| Business model | 15 | `business-model.ts` |
| Competition | 15 | `competition.ts` |
| Financial | 15 | `financial.ts` (needs cash on hand and monthly burn, otherwise unscored) |
| Execution | 10 | `execution.ts` (team capability as a whole, nothing about an individual) |
| Technology | 8 | `technology.ts` |
| Regulatory and external | 7 | `regulatory.ts` |

Each scorer adds indicator points from the provided inputs. Every indicator carries a code, a label, its points and an origin (MEASURED for a deterministic rule on provided data, INFERRED for a pattern from stored data, AI_GENERATED reserved for model text, which the engine never produces).

## Overall score, bands, confidence

`overall = sum(weight * score) / sum(weight)`, clamped and rounded to one decimal. Bands: 0 to 20 Very Low, up to 40 Low, up to 60 Moderate, up to 80 High, above 80 Critical. The cut points are configuration, not statistical thresholds.

Confidence combines the reliability of each input source (MEASURED 1.0, HISTORICAL 0.9, USER_PROVIDED 0.7, AI_GENERATED 0.4) with how many of the expected inputs were present, scaled by evidence quality (`0.6 + 0.4 * quality`, 0.6 when none). Completeness is the weight share of known dimensions.

## Missing data

Unknown never lowers risk. A dimension with no usable input is marked `known: false`, shows "Unavailable" in the UI, and counts in the overall score at the unknown prior (60, never below 50). It lowers confidence and completeness, and the response lists the inputs that would resolve it.

A dimension with some inputs does not treat the rest as safe. Each absent input adds a neutral share of the gap between the prior and the dimension's known baseline (`UNKNOWN_INPUT`, INFERRED), so a partial dimension scores toward the prior and not toward its provided fields alone. Adding an adverse input raises the score. Withholding an input that would have been worse than its neutral share can still lower the score, because the share is an average. This is a known limit. The scoring rule changed in this review pass before any release, so `risk-v1` was not bumped. Any assessment stored by an earlier build was scored with the old rule and should be rerun.

## Historical comparison

Similar startups come from the Feature 01 matching service. Comparable failed startups add a `HISTORICAL_PATTERN` indicator (INFERRED) to dimensions that are already scored from their own inputs, so history cannot turn an unknown dimension into a known one. Similarity is not causation. Stored facts in the catalogue are mostly unsourced (see [DATA_SOURCES.md](DATA_SOURCES.md)), and the history analysis lists its limitations.

## Signals

A signal is created for each indicator worth 15 points or more, and one INSUFFICIENT_DATA signal (MEDIUM) for each dimension that cannot be scored. Severity of indicator signals comes from the dimension effective score. Signals are de-duplicated against open signals of the same idea. Status changes follow the transition table in [RISK_ENGINE_API.md](RISK_ENGINE_API.md).

## Scenarios

`simulateScenario` (`src/lib/risk/scenarios.ts`) copies the stored input, applies one bounded change, and rescores with the same engine. It reports baseline, scenario and delta, and lists its assumptions. It never invents a missing input. It is hypothetical and is not a forecast.

## Trend

`buildTrend` (`src/lib/risk/trend.ts`) lists stored assessments of the same idea by time. A delta is shown only between runs with the same algorithm and configuration version. A change reflects changed inputs or configuration.

## Explanations

Statements are built from the stored result and stored evidence. A language model can be enabled only to phrase claims. Each model claim must cite retrieved evidence ids and any number in it must appear in that evidence, otherwise it is dropped. If nothing survives, the deterministic template is used. The model cannot change a score.

## Known limits

No calibration, no validation set, no backtest. Inputs are mostly user provided. The seed catalogue is small and unverified. Weights are expert judgement. Do not use the score to make a funding or investment decision on its own.
