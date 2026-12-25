import { buildGraph, criticalPath, topologicalSort, type GraphEdge } from "./graph/graph.js";

export const COMPLETION_WINDOW_DAYS = 28;
export const STALE_THRESHOLD_DAYS = 14;
export const DEFAULT_TASK_DURATION_DAYS = 3;
export const FALLBACK_VELOCITY_FLOOR_TASKS_PER_WEEK = 0.25;
export const BUSINESS_DAYS_PER_WEEK = 5;
export const SIMULATION_COUNT = 500;
export const MAX_RISK_EXPOSURE_DAYS = 12;
export const EVIDENCE_HALF_LIFE_DAYS = 30;

const MS_PER_DAY = 86_400_000;

export type ForecastStatus = "AVAILABLE" | "LOW_CONFIDENCE" | "COMPLETE" | "UNAVAILABLE";
export type ForecastConfidence = "HIGH" | "MEDIUM" | "LOW" | "UNAVAILABLE";
export type EvidenceFreshness = "FRESH" | "MIXED" | "STALE" | "MISSING";
export type EvidenceQualityStatus = "SUFFICIENT" | "DEGRADED" | "CONFLICTED" | "MISSING";

export interface DeliveryHealthTaskInput {
  id: string;
  title: string;
  status: string;
  completed: boolean;
  createdAt: Date;
  updatedAt: Date;
  dueDate: Date | null;
  plannedDurationDays: number | null;
  plannedEnd: Date | null;
}

export interface DeliveryHealthEdgeInput {
  from: string;
  to: string;
  type: GraphEdge["type"] | null;
}

export interface DeliveryHealthCompletionInput {
  taskId: string;
  changedAt?: Date;
}

export interface DeliveryHealthTruthInput {
  taskId: string;
  declaredStatus: string;
  observedStatus: string;
  confidence: number;
  explanation: string;
  evidenceCount: number;
  reconciledAt: Date | null;
}

export interface DeliveryHealthEvidenceInput {
  id?: string;
  taskId: string;
  evidenceType?: string;
  observedStatus?: string;
  confidence?: number;
  capturedAt: Date;
}

export interface DeliveryHealthInput {
  project: { id: string; name: string };
  referenceDate: Date;
  tasks: DeliveryHealthTaskInput[];
  edges: DeliveryHealthEdgeInput[];
  completions: DeliveryHealthCompletionInput[];
  baselinePlannedEnds: Date[];
  truths: DeliveryHealthTruthInput[];
  evidence: DeliveryHealthEvidenceInput[];
}

export interface EvidenceConflictDetail {
  taskId: string;
  taskTitle: string;
  reason: "TRUTH_CONFLICT" | "DECLARED_OBSERVED_MISMATCH" | "COMPETING_EVIDENCE_SIGNALS";
  declaredStatus: string;
  observedStatus: string;
  rawObservedStatuses: string[];
  explanation: string;
}

export interface DeliveryHealthRiskFactor {
  code: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  count: number;
  taskIds: string[];
  explanation: string;
}

export interface DeliveryHealthResult {
  referenceDate: string;
  project: { id: string; name: string };
  measurements: {
    kind: "MEASURED_FACTS";
    asOf: string;
    tasks: {
      total: number;
      completed: number;
      open: number;
      blocked: number;
      overdue: number;
      stale: number;
      waitingOnPredecessors: number;
      withSavedDuration: number;
    };
    completions: {
      windowDays: number;
      windowStart: string;
      windowEnd: string;
      completedTaskCount: number;
      observedVelocityTasksPerWeek: number | null;
    };
    dependencies: {
      edgeCount: number;
      graphValid: boolean;
      cyclicTaskIds: string[];
    };
    baseline: {
      available: boolean;
      plannedEndDate: string | null;
    };
    evidence: {
      observationCount: number;
      excludedFutureObservationCount: number;
      tasksWithEvidenceCount: number;
      reconciledTaskCount: number;
      verifiedTaskCount: number;
      unverifiedTaskCount: number;
      evidenceCoverage: number | null;
      averageTruthConfidence: number | null;
      latestEvidenceAt: string | null;
      latestEvidenceAgeDays: number | null;
      staleEvidenceCount: number;
      conflictingTruthCount: number;
      declaredVsObservedMismatchCount: number;
      rawSignalConflictTaskCount: number;
    };
  };
  health: {
    kind: "HEURISTIC_ESTIMATE";
    score: number;
    label: "HEALTHY" | "WATCH" | "AT_RISK";
    openTasks: number;
    completedTasks: number;
    blockedTasks: number;
    evidenceCoverage: number;
    averageEvidenceConfidence: number;
    latestEvidenceAt: Date | null;
  };
  forecast: {
    kind: "FORECAST_ESTIMATE";
    status: ForecastStatus;
    p50: Date | null;
    p85: Date | null;
    p50BusinessDays: number | null;
    p85BusinessDays: number | null;
    velocityTasksPerWeek: number | null;
    velocitySource: "OBSERVED_28D_COMPLETIONS" | "FALLBACK_COMPLETED_COUNT" | "FALLBACK_MINIMUM_FLOOR" | "UNAVAILABLE";
    sampleCount: number;
    simulationCount: number;
    confidence: ForecastConfidence;
    confidenceDetails: {
      level: ForecastConfidence;
      score: number;
      baseLevelFromSamples: ForecastConfidence;
      downgradeReasons: string[];
      rationale: string;
    };
    basis: string;
    evidence: {
      completionSamples: {
        count: number;
        windowDays: number;
        windowStart: string;
        windowEnd: string;
        usedForVelocity: boolean;
      };
      criticalPath: {
        graphValid: boolean;
        allTasksDays: number | null;
        remainingTasksDays: number | null;
        fallbackUsed: boolean;
      };
      taskDurations: {
        openTasks: number;
        withSavedPlanDuration: number;
        usingDefaultFallback: number;
        defaultDurationDays: number;
      };
      externalEvidence: {
        count: number;
        tasksWithEvidenceCount: number;
        verifiedTaskCount: number;
        latestCapturedAt: string | null;
        freshness: EvidenceFreshness;
        staleTaskCount: number;
        conflictCount: number;
      };
      baseline: {
        available: boolean;
        plannedEndDate: string | null;
      };
    };
    assumptions: string[];
  };
  drift: {
    kind: "FORECAST_ESTIMATE";
    baselineDate: Date | null;
    p50Days: number | null;
    p85Days: number | null;
    status: "AT_RISK" | "ON_TRACK" | "NO_BASELINE" | "UNAVAILABLE";
  };
  evidenceQuality: {
    status: EvidenceQualityStatus;
    freshness: EvidenceFreshness;
    staleThresholdDays: number;
    latestEvidenceAt: string | null;
    latestEvidenceAgeDays: number | null;
    missing: {
      hasTasks: boolean;
      hasCompletionHistory: boolean;
      hasExternalEvidence: boolean;
      hasBaselinePlan: boolean;
      unverifiedTaskCount: number;
      unverifiedTaskIds: string[];
      tasksWithoutSavedDurationCount: number;
      tasksWithoutSavedDurationIds: string[];
    };
    stale: {
      staleTaskCount: number;
      staleTaskIds: string[];
      staleEvidenceCount: number;
      tasksWithStaleEvidenceCount: number;
      tasksWithStaleEvidenceIds: string[];
    };
    conflicts: {
      count: number;
      taskIds: string[];
      items: EvidenceConflictDetail[];
    };
  };
  riskFactors: DeliveryHealthRiskFactor[];
  limitations: string[];
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isValidDate(value: Date | null | undefined): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function roundTo(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

function ceilInt(value: number): number {
  const result = Math.ceil(value);
  return result === 0 ? 0 : result;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function plusBusinessDays(start: Date, days: number): Date {
  const date = new Date(start.getTime());
  if (!Number.isFinite(days) || days <= 0) return date;
  let remaining = Math.ceil(days);
  while (remaining > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6) remaining--;
  }
  return date;
}

function hasDeclaredObservedMismatch(declared: string, observed: string): boolean {
  if (observed === "UNVERIFIED" || observed === "CONFLICT") return false;
  if (declared === "DONE") return observed === "AT_RISK" || observed === "IN_PROGRESS";
  if (declared === "TODO") {
    return ["COMPLETE", "PARTIALLY_COMPLETE", "IN_PROGRESS", "AT_RISK"].includes(observed);
  }
  if (declared === "BLOCKED") return observed === "COMPLETE";
  if (declared === "IN_PROGRESS") return observed === "AT_RISK" || observed === "COMPLETE";
  return false;
}

function hasCompetingRawSignals(observedStatuses: Set<string>): boolean {
  if (observedStatuses.size < 2) return false;
  const hasRisk = observedStatuses.has("AT_RISK");
  const hasProgress =
    observedStatuses.has("IN_PROGRESS") ||
    observedStatuses.has("PARTIALLY_COMPLETE") ||
    observedStatuses.has("COMPLETE");
  return hasRisk && hasProgress;
}

function confidenceRank(level: ForecastConfidence): number {
  switch (level) {
    case "UNAVAILABLE":
      return 0;
    case "LOW":
      return 1;
    case "MEDIUM":
      return 2;
    case "HIGH":
      return 3;
  }
}

function minConfidence(a: ForecastConfidence, b: ForecastConfidence): ForecastConfidence {
  return confidenceRank(a) <= confidenceRank(b) ? a : b;
}

/**
 * Computes project delivery health, deterministic forecast estimates, and explicit
 * evidence quality diagnostics from normalized project records and a fixed referenceDate.
 */
export function calculateDeliveryHealth(input: DeliveryHealthInput): DeliveryHealthResult {
  if (!isValidDate(input.referenceDate)) {
    throw new Error("Invalid referenceDate");
  }
  const now = new Date(input.referenceDate.getTime());
  const nowMs = now.getTime();
  const windowStart = new Date(nowMs - COMPLETION_WINDOW_DAYS * MS_PER_DAY);
  const windowStartMs = windowStart.getTime();
  const staleCutoffMs = nowMs - STALE_THRESHOLD_DAYS * MS_PER_DAY;

  const tasks = [...input.tasks].sort((a, b) => compareStrings(a.id, b.id));
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const taskIds = new Set(tasks.map((task) => task.id));

  const edges = input.edges
    .filter((edge) => taskIds.has(edge.from) && taskIds.has(edge.to))
    .map((edge) => ({
      from: edge.from,
      to: edge.to,
      type: (edge.type ?? "FINISH_TO_START") as NonNullable<GraphEdge["type"]>,
    }))
    .sort(
      (a, b) =>
        compareStrings(a.from, b.from) ||
        compareStrings(a.to, b.to) ||
        compareStrings(a.type, b.type),
    );

  const completionIds = new Set<string>();
  for (const item of input.completions) {
    if (!item.taskId) continue;
    if (item.changedAt !== undefined) {
      if (!isValidDate(item.changedAt)) continue;
      const changedMs = item.changedAt.getTime();
      if (changedMs < windowStartMs || changedMs > nowMs) continue;
    }
    completionIds.add(item.taskId);
  }
  const sortedCompletionIds = [...completionIds].sort(compareStrings);
  const sampleCount = sortedCompletionIds.length;

  const truthByTask = new Map<string, DeliveryHealthTruthInput>();
  const sortedTruths = [...input.truths]
    .filter((truth) => taskIds.has(truth.taskId))
    .sort((a, b) => compareStrings(a.taskId, b.taskId));
  for (const truth of sortedTruths) {
    const existing = truthByTask.get(truth.taskId);
    if (!existing) {
      truthByTask.set(truth.taskId, truth);
    } else if (
      isValidDate(truth.reconciledAt) &&
      (!isValidDate(existing.reconciledAt) ||
        truth.reconciledAt.getTime() > existing.reconciledAt.getTime())
    ) {
      truthByTask.set(truth.taskId, truth);
    }
  }
  const truths = [...truthByTask.values()].sort((a, b) => compareStrings(a.taskId, b.taskId));

  let excludedFutureEvidenceCount = 0;
  const validEvidence: DeliveryHealthEvidenceInput[] = [];
  for (const item of input.evidence) {
    if (!taskIds.has(item.taskId) || !isValidDate(item.capturedAt)) continue;
    if (item.capturedAt.getTime() > nowMs) {
      excludedFutureEvidenceCount++;
      continue;
    }
    validEvidence.push(item);
  }
  validEvidence.sort(
    (a, b) =>
      a.capturedAt.getTime() - b.capturedAt.getTime() ||
      compareStrings(a.taskId, b.taskId) ||
      compareStrings(a.id ?? "", b.id ?? ""),
  );

  const isTaskDone = (task: DeliveryHealthTaskInput) =>
    task.completed || task.status.toUpperCase() === "DONE";

  const completedTasks = tasks.filter(isTaskDone);
  const completedCount = completedTasks.length;
  const remaining = tasks.filter((task) => !isTaskDone(task));
  const remainingIds = new Set(remaining.map((task) => task.id));

  const taskDurationOf = (task: DeliveryHealthTaskInput): { days: number; saved: boolean } => {
    if (
      typeof task.plannedDurationDays === "number" &&
      Number.isFinite(task.plannedDurationDays) &&
      task.plannedDurationDays > 0
    ) {
      return { days: Math.ceil(task.plannedDurationDays), saved: true };
    }
    return { days: DEFAULT_TASK_DURATION_DAYS, saved: false };
  };

  const tasksWithSavedDuration = remaining.filter((task) => taskDurationOf(task).saved);
  const tasksWithoutSavedDuration = remaining.filter((task) => !taskDurationOf(task).saved);

  const hasHistory = sampleCount > 0;
  const weeklyThroughput = sampleCount / 4;
  const fallbackFromCompleted = completedCount / 4;
  const fallbackVelocity = Math.max(FALLBACK_VELOCITY_FLOOR_TASKS_PER_WEEK, fallbackFromCompleted);
  const velocity = hasHistory ? weeklyThroughput : fallbackVelocity;
  const velocitySource: DeliveryHealthResult["forecast"]["velocitySource"] =
    tasks.length === 0
      ? "UNAVAILABLE"
      : hasHistory
        ? "OBSERVED_28D_COMPLETIONS"
        : fallbackFromCompleted >= FALLBACK_VELOCITY_FLOOR_TASKS_PER_WEEK
          ? "FALLBACK_COMPLETED_COUNT"
          : "FALLBACK_MINIMUM_FLOOR";

  const ids = tasks.map((task) => task.id);
  const graph = buildGraph(ids, edges);
  const fullSort = topologicalSort(graph);
  let graphIsValid = fullSort.cyclicNodes.length === 0;
  let criticalPathDays: number | null = null;
  if (graphIsValid) {
    try {
      const taskDuration = Object.fromEntries(tasks.map((task) => [task.id, taskDurationOf(task).days]));
      criticalPathDays = criticalPath(graph, taskDuration).duration;
    } catch {
      graphIsValid = false;
    }
  }

  const remainingEdges = edges.filter(
    (edge) => remainingIds.has(edge.from) && remainingIds.has(edge.to),
  );
  const remainingGraph = buildGraph(remainingIds, remainingEdges);
  let remainingCriticalPath: number | null = null;
  if (graphIsValid) {
    try {
      const remainingDurations = Object.fromEntries(
        remaining.map((task) => [task.id, taskDurationOf(task).days]),
      );
      remainingCriticalPath = criticalPath(remainingGraph, remainingDurations).duration;
    } catch {
      graphIsValid = false;
    }
  }

  const remainingDurationSum = remaining.reduce((sum, task) => sum + taskDurationOf(task).days, 0);
  const remainingDuration =
    remainingCriticalPath && remainingCriticalPath > 0
      ? remainingCriticalPath
      : remaining.length > 0
        ? remainingDurationSum
        : 0;

  const completedSet = new Set(completedTasks.map((task) => task.id));
  const predecessorMap = new Map<string, string[]>();
  for (const edge of edges) {
    predecessorMap.set(edge.to, [...(predecessorMap.get(edge.to) ?? []), edge.from]);
  }

  const blocked = remaining.filter((task) => task.status.toUpperCase() === "BLOCKED");
  const overdue = remaining.filter((task) => isValidDate(task.dueDate) && task.dueDate.getTime() < nowMs);
  const staleTasks = remaining.filter(
    (task) => isValidDate(task.updatedAt) && task.updatedAt.getTime() < staleCutoffMs,
  );
  const waiting = remaining.filter((task) =>
    (predecessorMap.get(task.id) ?? []).some((prior) => !completedSet.has(prior)),
  );

  // Evidence freshness & quality evaluation
  const evidenceByTask = new Map<string, DeliveryHealthEvidenceInput[]>();
  let staleEvidenceCount = 0;
  let latestEvidenceMs: number | null = null;

  for (const item of validEvidence) {
    const ms = item.capturedAt.getTime();
    if (latestEvidenceMs === null || ms > latestEvidenceMs) latestEvidenceMs = ms;
    if (ms < staleCutoffMs) staleEvidenceCount++;
    evidenceByTask.set(item.taskId, [...(evidenceByTask.get(item.taskId) ?? []), item]);
  }

  const tasksWithStaleEvidenceIds: string[] = [];
  for (const [taskId, items] of [...evidenceByTask.entries()].sort(([a], [b]) => compareStrings(a, b))) {
    const latestTaskEvidenceMs = Math.max(...items.map((item) => item.capturedAt.getTime()));
    if (latestTaskEvidenceMs < staleCutoffMs) {
      tasksWithStaleEvidenceIds.push(taskId);
    }
  }

  const latestEvidenceAtIso = latestEvidenceMs !== null ? new Date(latestEvidenceMs).toISOString() : null;
  const latestEvidenceAgeDays =
    latestEvidenceMs !== null ? roundTo((nowMs - latestEvidenceMs) / MS_PER_DAY, 2) : null;

  const evidenceFreshness: EvidenceFreshness =
    validEvidence.length === 0
      ? "MISSING"
      : latestEvidenceMs !== null && latestEvidenceMs < staleCutoffMs
        ? "STALE"
        : tasksWithStaleEvidenceIds.length > 0
          ? "MIXED"
          : "FRESH";

  const verifiedTruths = truths.filter((truth) => truth.observedStatus.toUpperCase() !== "UNVERIFIED");
  const unverifiedTaskIds = tasks
    .filter((task) => {
      const truth = truthByTask.get(task.id);
      return !truth || truth.observedStatus.toUpperCase() === "UNVERIFIED";
    })
    .map((task) => task.id);

  // Conflicting evidence detection (truth conflicts, declared-vs-observed mismatches, competing raw signals)
  const conflictItems: EvidenceConflictDetail[] = [];
  let conflictingTruthCount = 0;
  let declaredVsObservedMismatchCount = 0;
  let rawSignalConflictTaskCount = 0;

  for (const task of tasks) {
    const declaredStatus = isTaskDone(task) ? "DONE" : task.status.toUpperCase();
    const truth = truthByTask.get(task.id);
    const taskEvidence = evidenceByTask.get(task.id) ?? [];
    const rawStatusesSet = new Set(
      taskEvidence
        .map((item) => item.observedStatus?.toUpperCase())
        .filter((status): status is string => Boolean(status)),
    );
    const rawObservedStatuses = [...rawStatusesSet].sort(compareStrings);
    const rawConflict = hasCompetingRawSignals(rawStatusesSet);
    if (rawConflict) rawSignalConflictTaskCount++;

    const observedStatus = truth?.observedStatus.toUpperCase() ?? "UNVERIFIED";
    if (truth && observedStatus === "CONFLICT") {
      conflictingTruthCount++;
      conflictItems.push({
        taskId: task.id,
        taskTitle: task.title,
        reason: "TRUTH_CONFLICT",
        declaredStatus,
        observedStatus,
        rawObservedStatuses,
        explanation: truth.explanation || "Reconciled external evidence contains competing signals.",
      });
      continue;
    }

    if (truth && hasDeclaredObservedMismatch(declaredStatus, observedStatus)) {
      declaredVsObservedMismatchCount++;
      conflictItems.push({
        taskId: task.id,
        taskTitle: task.title,
        reason: "DECLARED_OBSERVED_MISMATCH",
        declaredStatus,
        observedStatus,
        rawObservedStatuses,
        explanation: `Task status is declared as ${declaredStatus}, while reconciled external evidence indicates ${observedStatus}.`,
      });
      continue;
    }

    if (rawConflict) {
      conflictItems.push({
        taskId: task.id,
        taskTitle: task.title,
        reason: "COMPETING_EVIDENCE_SIGNALS",
        declaredStatus,
        observedStatus,
        rawObservedStatuses,
        explanation: `External evidence contains competing observations (${rawObservedStatuses.join(" vs. ")}) for this task.`,
      });
    }
  }

  const conflictTaskIds = conflictItems.map((item) => item.taskId);
  const hasExternalEvidence = validEvidence.length > 0 || verifiedTruths.length > 0;

  const evidenceQualityStatus: EvidenceQualityStatus =
    tasks.length === 0 || !hasExternalEvidence
      ? "MISSING"
      : conflictItems.length > 0
        ? "CONFLICTED"
        : evidenceFreshness === "STALE" ||
            evidenceFreshness === "MIXED" ||
            !hasHistory ||
            unverifiedTaskIds.length > 0 ||
            !graphIsValid
          ? "DEGRADED"
          : "SUFFICIENT";

  // Baseline planned end
  const plannedEndValues = input.baselinePlannedEnds
    .filter(isValidDate)
    .map((date) => date.getTime())
    .sort((a, b) => a - b);
  const plannedEnd = plannedEndValues.length ? new Date(plannedEndValues[plannedEndValues.length - 1]!) : null;

  // Confidence derivation (sample-count base + non-overstating caps)
  const baseLevelFromSamples: ForecastConfidence =
    tasks.length === 0
      ? "UNAVAILABLE"
      : sampleCount >= 8
        ? "HIGH"
        : sampleCount >= 3
          ? "MEDIUM"
          : "LOW";

  let confidence: ForecastConfidence = baseLevelFromSamples;
  let confidenceScore =
    tasks.length === 0
      ? 0
      : sampleCount >= 8
        ? Math.min(0.95, 0.75 + (sampleCount - 8) * 0.025)
        : sampleCount >= 3
          ? 0.55 + (sampleCount - 3) * 0.03
          : sampleCount >= 1
            ? 0.25 + (sampleCount - 1) * 0.05
            : 0.15;

  const downgradeReasons: string[] = [];
  if (tasks.length === 0) {
    downgradeReasons.push("No tasks exist in this project.");
  } else {
    if (!graphIsValid) {
      confidence = minConfidence(confidence, "LOW");
      confidenceScore = Math.min(confidenceScore, 0.25);
      downgradeReasons.push("Dependency graph contains a cycle, preventing critical-path calculation.");
    }
    if (conflictItems.length > 0) {
      confidence = minConfidence(confidence, "LOW");
      confidenceScore = Math.min(confidenceScore, 0.3);
      downgradeReasons.push(
        `${conflictItems.length} task(s) have conflicting evidence or declared-vs-observed status mismatches.`,
      );
    }
    if (!hasExternalEvidence) {
      confidence = minConfidence(confidence, "MEDIUM");
      confidenceScore = Math.min(confidenceScore, 0.6);
      downgradeReasons.push("No external task evidence or verified task truth is available.");
    } else if (evidenceFreshness === "STALE") {
      confidence = minConfidence(confidence, "MEDIUM");
      confidenceScore = Math.min(confidenceScore, 0.6);
      downgradeReasons.push(
        `All external evidence is stale (older than ${STALE_THRESHOLD_DAYS} days as of the reference date).`,
      );
    } else if (evidenceFreshness === "MIXED") {
      confidence = minConfidence(confidence, "MEDIUM");
      confidenceScore = Math.min(confidenceScore, 0.65);
      downgradeReasons.push(
        `${tasksWithStaleEvidenceIds.length} task(s) rely on stale evidence (older than ${STALE_THRESHOLD_DAYS} days).`,
      );
    }
    if (remaining.length > 0 && tasksWithSavedDuration.length === 0) {
      confidence = minConfidence(confidence, "MEDIUM");
      confidenceScore = Math.min(confidenceScore, 0.65);
      downgradeReasons.push(
        `All ${remaining.length} open task(s) lack saved execution-plan durations and use the ${DEFAULT_TASK_DURATION_DAYS}-business-day fallback.`,
      );
    }
    if (remaining.length > 0 && !hasHistory) {
      downgradeReasons.push("No recent task completions in the 28-day window; velocity uses a fallback estimate.");
    }
  }
  confidenceScore = roundTo(clamp(confidenceScore, 0, 1), 2);

  // Forecast calculation
  let p50: Date | null = null;
  let p85: Date | null = null;
  let p50BusinessDays: number | null = null;
  let p85BusinessDays: number | null = null;
  let forecastStatus: ForecastStatus;
  let basis: string;

  if (tasks.length === 0) {
    forecastStatus = "UNAVAILABLE";
    basis = "Forecast unavailable: the project has no tasks.";
  } else if (remaining.length === 0) {
    forecastStatus = "COMPLETE";
    p50BusinessDays = 0;
    p85BusinessDays = 0;
    p50 = new Date(nowMs);
    p85 = new Date(nowMs);
    basis = "All project tasks are marked completed; 0 remaining business days.";
  } else {
    const throughputDays = Math.ceil((remaining.length / velocity) * BUSINESS_DAYS_PER_WEEK);
    const baselineDays = Math.max(remainingDuration, throughputDays);
    const seedInput = `${input.project.id}:${remaining.map((task) => task.id).join(":")}:${sampleCount}:${velocity.toFixed(3)}`;
    let seed =
      [...seedInput].reduce(
        (hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619),
        2166136261,
      ) >>> 0;
    const random = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 4294967296;
    };
    const riskExposure = Math.min(
      MAX_RISK_EXPOSURE_DAYS,
      blocked.length * 2.5 + overdue.length * 1.5 + waiting.length * 0.75 + staleTasks.length * 0.5,
    );
    const samples = Array.from({ length: SIMULATION_COUNT }, () => {
      const velocityFactor = hasHistory ? 0.65 + random() * 0.7 : 0.5 + random() * 0.7;
      const scheduleDelay = random() * riskExposure;
      return (
        Math.max(
          remainingDuration,
          (remaining.length / Math.max(0.1, velocity * velocityFactor)) * BUSINESS_DAYS_PER_WEEK,
          baselineDays,
        ) + scheduleDelay
      );
    }).sort((a, b) => a - b);
    const percentile = (value: number) =>
      samples[Math.min(samples.length - 1, Math.ceil(value * samples.length) - 1)] ?? 0;

    p50BusinessDays = ceilInt(percentile(0.5));
    p85BusinessDays = ceilInt(percentile(0.85));
    p50 = plusBusinessDays(now, p50BusinessDays);
    p85 = plusBusinessDays(now, p85BusinessDays);
    forecastStatus = confidence === "LOW" ? "LOW_CONFIDENCE" : "AVAILABLE";
    basis = hasHistory
      ? `${SIMULATION_COUNT} seeded simulations using completion history, dependency critical path, and current risk factors`
      : `${SIMULATION_COUNT} seeded simulations with a conservative fallback; no recent completion history is available`;
  }

  // Assumptions actually applied in this evaluation
  const assumptions: string[] = [];
  if (tasks.length === 0) {
    assumptions.push("No project tasks exist, so no velocity calculation or Monte Carlo simulation was run.");
  } else if (remaining.length === 0) {
    assumptions.push("All tasks are marked completed, so remaining work duration is assumed to be 0 business days.");
  } else {
    assumptions.push(
      `Velocity is evaluated over a ${COMPLETION_WINDOW_DAYS}-day lookback window ending at the reference date and converted at ${BUSINESS_DAYS_PER_WEEK} business days per week.`,
    );
    assumptions.push(
      `P50 and P85 dates come from ${SIMULATION_COUNT} deterministic seeded simulations with risk delay capped at ${MAX_RISK_EXPOSURE_DAYS} business days.`,
    );
    if (!hasHistory) {
      assumptions.push(
        `No completions were recorded in the ${COMPLETION_WINDOW_DAYS}-day window; velocity falls back to max(${FALLBACK_VELOCITY_FLOOR_TASKS_PER_WEEK}, completedTasks / 4) tasks per week.`,
      );
    }
    if (tasksWithoutSavedDuration.length > 0) {
      assumptions.push(
        `${tasksWithoutSavedDuration.length} of ${remaining.length} open task(s) lack a saved execution-plan duration and assume ${DEFAULT_TASK_DURATION_DAYS} business days each.`,
      );
    }
    if (!graphIsValid) {
      assumptions.push(
        "The dependency graph contains a cycle; remaining duration falls back to the sum of open task durations instead of critical-path scheduling.",
      );
    }
  }
  if (tasks.length > 0 && !hasExternalEvidence) {
    assumptions.push(
      "No external task evidence or verified task truth is recorded; delivery health relies solely on internal task state and history.",
    );
  }
  if (evidenceFreshness === "STALE" || evidenceFreshness === "MIXED") {
    assumptions.push(
      `External evidence older than ${STALE_THRESHOLD_DAYS} days is treated as stale and caps forecast confidence.`,
    );
  }
  if (conflictItems.length > 0) {
    assumptions.push(
      "Conflicting evidence and declared-vs-observed status mismatches are preserved explicitly and cap forecast confidence at LOW.",
    );
  }

  // Risk factors (existing + explicit evidence-quality signals)
  const riskFactors: DeliveryHealthRiskFactor[] = [
    ...(tasks.length === 0
      ? [
          {
            code: "NO_PROJECT_TASKS",
            severity: "MEDIUM" as const,
            count: 0,
            taskIds: [],
            explanation: "The project has no tasks, so a delivery forecast cannot be computed.",
          },
        ]
      : []),
    ...(blocked.length
      ? [
          {
            code: "BLOCKED_TASKS",
            severity: "HIGH" as const,
            count: blocked.length,
            taskIds: blocked.map((task) => task.id),
            explanation: "Blocked tasks directly prevent downstream work.",
          },
        ]
      : []),
    ...(overdue.length
      ? [
          {
            code: "OVERDUE_TASKS",
            severity: "HIGH" as const,
            count: overdue.length,
            taskIds: overdue.map((task) => task.id),
            explanation: "Open tasks have passed their due dates.",
          },
        ]
      : []),
    ...(waiting.length
      ? [
          {
            code: "DEPENDENCY_WAIT",
            severity: (waiting.length > 3 ? "HIGH" : "MEDIUM") as "HIGH" | "MEDIUM",
            count: waiting.length,
            taskIds: waiting.map((task) => task.id),
            explanation: "Tasks are waiting on unfinished predecessors.",
          },
        ]
      : []),
    ...(staleTasks.length
      ? [
          {
            code: "STALE_TASKS",
            severity: "MEDIUM" as const,
            count: staleTasks.length,
            taskIds: staleTasks.map((task) => task.id),
            explanation: "Open tasks have not changed in at least two weeks.",
          },
        ]
      : []),
    ...(!hasHistory && remaining.length
      ? [
          {
            code: "LOW_FORECAST_SAMPLE",
            severity: "LOW" as const,
            count: remaining.length,
            taskIds: [],
            explanation:
              "There is no recent completion history; the date range uses a conservative fallback.",
          },
        ]
      : []),
    ...(!graphIsValid
      ? [
          {
            code: "INVALID_DEPENDENCY_GRAPH",
            severity: "HIGH" as const,
            count: 1,
            taskIds: fullSort.cyclicNodes,
            explanation: "The dependency graph could not be used for a critical path calculation.",
          },
        ]
      : []),
    ...(tasks.length > 0 && !hasExternalEvidence
      ? [
          {
            code: "MISSING_EXTERNAL_EVIDENCE",
            severity: "MEDIUM" as const,
            count: tasks.length,
            taskIds: unverifiedTaskIds,
            explanation:
              "No external delivery evidence or reconciled task truth is recorded for this project.",
          },
        ]
      : []),
    ...(validEvidence.length > 0 && (evidenceFreshness === "STALE" || evidenceFreshness === "MIXED")
      ? [
          {
            code: "STALE_EVIDENCE",
            severity: "MEDIUM" as const,
            count: tasksWithStaleEvidenceIds.length,
            taskIds: tasksWithStaleEvidenceIds,
            explanation:
              evidenceFreshness === "STALE"
                ? `All external evidence is older than ${STALE_THRESHOLD_DAYS} days as of the reference date.`
                : `${tasksWithStaleEvidenceIds.length} task(s) only have external evidence older than ${STALE_THRESHOLD_DAYS} days.`,
          },
        ]
      : []),
    ...(conflictItems.length > 0
      ? [
          {
            code: "CONFLICTING_EVIDENCE",
            severity: "HIGH" as const,
            count: conflictItems.length,
            taskIds: conflictTaskIds,
            explanation:
              "Reconciled truth conflicts, declared-vs-observed mismatches, or competing evidence signals were detected.",
          },
        ]
      : []),
  ];

  // Drift against latest execution plan baseline
  const drift: DeliveryHealthResult["drift"] = !plannedEnd
    ? { kind: "FORECAST_ESTIMATE", baselineDate: null, p50Days: null, p85Days: null, status: "NO_BASELINE" }
    : p50 === null || p85 === null
      ? { kind: "FORECAST_ESTIMATE", baselineDate: plannedEnd, p50Days: null, p85Days: null, status: "UNAVAILABLE" }
      : {
          kind: "FORECAST_ESTIMATE",
          baselineDate: plannedEnd,
          p50Days: ceilInt((p50.getTime() - plannedEnd.getTime()) / MS_PER_DAY),
          p85Days: ceilInt((p85.getTime() - plannedEnd.getTime()) / MS_PER_DAY),
          status: p50.getTime() > plannedEnd.getTime() ? "AT_RISK" : "ON_TRACK",
        };

  const averageConfidenceRaw = truths.length
    ? truths.reduce((sum, truth) => sum + clamp(Number.isFinite(truth.confidence) ? truth.confidence : 0, 0, 1), 0) /
      truths.length
    : null;
  const truthCoverageRaw = tasks.length ? roundTo(verifiedTruths.length / tasks.length, 2) : null;

  const penalty = Math.min(
    60,
    blocked.length * 12 + overdue.length * 8 + waiting.length * 3 + staleTasks.length * 2,
  );
  const healthScore = Math.max(0, 100 - penalty);

  const confidenceRationale =
    downgradeReasons.length > 0
      ? `Confidence is ${confidence} (base ${baseLevelFromSamples} from ${sampleCount} completion sample(s); capped because: ${downgradeReasons.join(" ")})`
      : `Confidence is ${confidence} based on ${sampleCount} completion sample(s) with valid dependency graph, external evidence, and saved plan durations.`;

  return {
    referenceDate: now.toISOString(),
    project: { id: input.project.id, name: input.project.name },
    measurements: {
      kind: "MEASURED_FACTS",
      asOf: now.toISOString(),
      tasks: {
        total: tasks.length,
        completed: completedCount,
        open: remaining.length,
        blocked: blocked.length,
        overdue: overdue.length,
        stale: staleTasks.length,
        waitingOnPredecessors: waiting.length,
        withSavedDuration: tasksWithSavedDuration.length,
      },
      completions: {
        windowDays: COMPLETION_WINDOW_DAYS,
        windowStart: windowStart.toISOString(),
        windowEnd: now.toISOString(),
        completedTaskCount: sampleCount,
        observedVelocityTasksPerWeek: hasHistory ? roundTo(weeklyThroughput, 2) : null,
      },
      dependencies: {
        edgeCount: edges.length,
        graphValid: graphIsValid,
        cyclicTaskIds: fullSort.cyclicNodes,
      },
      baseline: {
        available: plannedEnd !== null,
        plannedEndDate: plannedEnd ? plannedEnd.toISOString() : null,
      },
      evidence: {
        observationCount: validEvidence.length,
        excludedFutureObservationCount: excludedFutureEvidenceCount,
        tasksWithEvidenceCount: evidenceByTask.size,
        reconciledTaskCount: truths.length,
        verifiedTaskCount: verifiedTruths.length,
        unverifiedTaskCount: unverifiedTaskIds.length,
        evidenceCoverage: truthCoverageRaw,
        averageTruthConfidence: averageConfidenceRaw !== null ? roundTo(averageConfidenceRaw, 2) : null,
        latestEvidenceAt: latestEvidenceAtIso,
        latestEvidenceAgeDays,
        staleEvidenceCount,
        conflictingTruthCount,
        declaredVsObservedMismatchCount,
        rawSignalConflictTaskCount,
      },
    },
    health: {
      kind: "HEURISTIC_ESTIMATE",
      score: healthScore,
      label: healthScore >= 80 ? "HEALTHY" : healthScore >= 55 ? "WATCH" : "AT_RISK",
      openTasks: remaining.length,
      completedTasks: completedCount,
      blockedTasks: blocked.length,
      evidenceCoverage: truthCoverageRaw ?? 0,
      averageEvidenceConfidence: averageConfidenceRaw !== null ? roundTo(averageConfidenceRaw, 2) : 0,
      latestEvidenceAt: latestEvidenceMs !== null ? new Date(latestEvidenceMs) : null,
    },
    forecast: {
      kind: "FORECAST_ESTIMATE",
      status: forecastStatus,
      p50,
      p85,
      p50BusinessDays,
      p85BusinessDays,
      velocityTasksPerWeek: tasks.length === 0 ? null : roundTo(velocity, 2),
      velocitySource,
      sampleCount,
      simulationCount: tasks.length === 0 || remaining.length === 0 ? 0 : SIMULATION_COUNT,
      confidence,
      confidenceDetails: {
        level: confidence,
        score: confidenceScore,
        baseLevelFromSamples,
        downgradeReasons,
        rationale: confidenceRationale,
      },
      basis,
      evidence: {
        completionSamples: {
          count: sampleCount,
          windowDays: COMPLETION_WINDOW_DAYS,
          windowStart: windowStart.toISOString(),
          windowEnd: now.toISOString(),
          usedForVelocity: hasHistory && remaining.length > 0,
        },
        criticalPath: {
          graphValid: graphIsValid,
          allTasksDays: criticalPathDays,
          remainingTasksDays: remainingCriticalPath,
          fallbackUsed: remaining.length > 0 && (!graphIsValid || !remainingCriticalPath),
        },
        taskDurations: {
          openTasks: remaining.length,
          withSavedPlanDuration: tasksWithSavedDuration.length,
          usingDefaultFallback: tasksWithoutSavedDuration.length,
          defaultDurationDays: DEFAULT_TASK_DURATION_DAYS,
        },
        externalEvidence: {
          count: validEvidence.length,
          tasksWithEvidenceCount: evidenceByTask.size,
          verifiedTaskCount: verifiedTruths.length,
          latestCapturedAt: latestEvidenceAtIso,
          freshness: evidenceFreshness,
          staleTaskCount: tasksWithStaleEvidenceIds.length,
          conflictCount: conflictItems.length,
        },
        baseline: {
          available: plannedEnd !== null,
          plannedEndDate: plannedEnd ? plannedEnd.toISOString() : null,
        },
      },
      assumptions,
    },
    drift,
    evidenceQuality: {
      status: evidenceQualityStatus,
      freshness: evidenceFreshness,
      staleThresholdDays: STALE_THRESHOLD_DAYS,
      latestEvidenceAt: latestEvidenceAtIso,
      latestEvidenceAgeDays,
      missing: {
        hasTasks: tasks.length > 0,
        hasCompletionHistory: hasHistory,
        hasExternalEvidence,
        hasBaselinePlan: plannedEnd !== null,
        unverifiedTaskCount: unverifiedTaskIds.length,
        unverifiedTaskIds,
        tasksWithoutSavedDurationCount: tasksWithoutSavedDuration.length,
        tasksWithoutSavedDurationIds: tasksWithoutSavedDuration.map((task) => task.id),
      },
      stale: {
        staleTaskCount: staleTasks.length,
        staleTaskIds: staleTasks.map((task) => task.id),
        staleEvidenceCount,
        tasksWithStaleEvidenceCount: tasksWithStaleEvidenceIds.length,
        tasksWithStaleEvidenceIds,
      },
      conflicts: {
        count: conflictItems.length,
        taskIds: conflictTaskIds,
        items: conflictItems,
      },
    },
    riskFactors,
    limitations: [
      "Forecasts and confidence scores are uncalibrated deterministic heuristics and have not been empirically calibrated against historical project outcomes.",
      "Velocity counts distinct tasks transitioning to DONE in the 28-day window without adjusting for task complexity, assignee capacity, partial availability, or holidays.",
      "Tasks without a saved execution-plan duration fall back to 3 business days, which can under- or over-estimate critical-path duration.",
      "The health score uses fixed task-risk penalties (capped at 60) and should be interpreted alongside evidenceQuality rather than as a validated failure probability.",
    ],
  };
}
