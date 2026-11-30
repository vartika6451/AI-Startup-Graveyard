/**
 * Calibration hook. v1 scores are NOT calibrated: no labelled dataset has been collected, so
 * no calibration metric is computed or implied. This module only defines the dataset type and
 * the interface a future calibration job would implement.
 */
export interface LabelledOutcome {
  assessmentId: string;
  label: "FAILED" | "SURVIVED";
  /** ISO date the outcome was observed. */
  observedAt: string;
  /** Stored source id supporting the label. A label without a source must not be used. */
  sourceId: string;
}

export interface CalibrationReport {
  algorithmVersion: string;
  sampleSize: number;
  /** Metrics are only present when a real calibration job produced them. */
  metrics?: Record<string, number>;
}

export interface CalibrationHook {
  evaluate(dataset: readonly LabelledOutcome[], algorithmVersion: string): Promise<CalibrationReport>;
}

export interface CalibrationStatus {
  calibrated: false;
  reason: string;
}

/** Always reports not calibrated. Replace only when a validated calibration job exists. */
export function calibrationStatus(dataset: readonly LabelledOutcome[] = []): CalibrationStatus {
  const usable = dataset.filter((d) => d.sourceId !== "").length;
  return { calibrated: false, reason: `Weights are heuristic. ${usable} labelled outcomes available. No calibration has been run.` };
}
