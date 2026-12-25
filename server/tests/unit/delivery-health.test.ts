import { describe, expect, it } from "vitest";
import {
  calculateDeliveryHealth,
  COMPLETION_WINDOW_DAYS,
  DEFAULT_TASK_DURATION_DAYS,
  STALE_THRESHOLD_DAYS,
  type DeliveryHealthInput,
} from "../../src/lib/delivery-health.js";

const BASE_REF = new Date("2026-10-20T12:00:00.000Z");

function daysAgo(days: number, from: Date = BASE_REF): Date {
  return new Date(from.getTime() - days * 86_400_000);
}

function daysAhead(days: number, from: Date = BASE_REF): Date {
  return new Date(from.getTime() + days * 86_400_000);
}

function makeHealthyFixture(referenceDate: Date = BASE_REF): DeliveryHealthInput {
  const doneIds = Array.from({ length: 8 }, (_, index) => `done-${index + 1}`);
  const openIds = ["open-1", "open-2", "open-3"];
  return {
    project: { id: "proj-1", name: "Alpha" },
    referenceDate,
    tasks: [
      ...doneIds.map((id, index) => ({
        id,
        title: `Completed ${index + 1}`,
        status: "DONE",
        completed: true,
        createdAt: daysAgo(25, referenceDate),
        updatedAt: daysAgo(index + 1, referenceDate),
        dueDate: null,
        plannedDurationDays: 2,
        plannedEnd: daysAgo(1, referenceDate),
      })),
      {
        id: "open-1",
        title: "Open 1",
        status: "IN_PROGRESS",
        completed: false,
        createdAt: daysAgo(10, referenceDate),
        updatedAt: daysAgo(1, referenceDate),
        dueDate: daysAhead(10, referenceDate),
        plannedDurationDays: 2,
        plannedEnd: daysAhead(10, referenceDate),
      },
      {
        id: "open-2",
        title: "Open 2",
        status: "TODO",
        completed: false,
        createdAt: daysAgo(10, referenceDate),
        updatedAt: daysAgo(2, referenceDate),
        dueDate: daysAhead(15, referenceDate),
        plannedDurationDays: 3,
        plannedEnd: daysAhead(15, referenceDate),
      },
      {
        id: "open-3",
        title: "Open 3",
        status: "TODO",
        completed: false,
        createdAt: daysAgo(10, referenceDate),
        updatedAt: daysAgo(3, referenceDate),
        dueDate: daysAhead(20, referenceDate),
        plannedDurationDays: 2,
        plannedEnd: daysAhead(20, referenceDate),
      },
    ],
    edges: [
      { from: "open-1", to: "open-2", type: "FINISH_TO_START" },
      { from: "open-2", to: "open-3", type: "FINISH_TO_START" },
    ],
    completions: doneIds.map((taskId, index) => ({
      taskId,
      changedAt: daysAgo(index + 1, referenceDate),
    })),
    baselinePlannedEnds: [daysAhead(30, referenceDate)],
    truths: [
      ...doneIds.map((taskId) => ({
        taskId,
        declaredStatus: "DONE",
        observedStatus: "COMPLETE",
        confidence: 0.95,
        explanation: "Deployment succeeded",
        evidenceCount: 1,
        reconciledAt: daysAgo(1, referenceDate),
      })),
      {
        taskId: "open-1",
        declaredStatus: "IN_PROGRESS",
        observedStatus: "IN_PROGRESS",
        confidence: 0.9,
        explanation: "PR open",
        evidenceCount: 1,
        reconciledAt: daysAgo(1, referenceDate),
      },
      {
        taskId: "open-2",
        declaredStatus: "TODO",
        observedStatus: "UNVERIFIED",
        confidence: 0,
        explanation: "Pending start",
        evidenceCount: 0,
        reconciledAt: daysAgo(1, referenceDate),
      },
      {
        taskId: "open-3",
        declaredStatus: "TODO",
        observedStatus: "UNVERIFIED",
        confidence: 0,
        explanation: "Pending start",
        evidenceCount: 0,
        reconciledAt: daysAgo(1, referenceDate),
      },
    ],
    evidence: [
      ...doneIds.map((taskId, index) => ({
        id: `ev-done-${index + 1}`,
        taskId,
        evidenceType: "DEPLOY_SUCCEEDED",
        observedStatus: "COMPLETE",
        confidence: 0.96,
        capturedAt: daysAgo(index + 1, referenceDate),
      })),
      {
        id: "ev-open-1",
        taskId: "open-1",
        evidenceType: "PULL_REQUEST_OPEN",
        observedStatus: "IN_PROGRESS",
        confidence: 0.95,
        capturedAt: daysAgo(1, referenceDate),
      },
    ],
  };
}

describe("calculateDeliveryHealth", () => {
  it("produces identical outputs for identical inputs and referenceDate regardless of input array order", () => {
    const first = calculateDeliveryHealth(makeHealthyFixture(BASE_REF));
    const permutedInput = makeHealthyFixture(new Date(BASE_REF.getTime()));
    permutedInput.tasks.reverse();
    permutedInput.edges.reverse();
    permutedInput.completions.reverse();
    permutedInput.truths.reverse();
    permutedInput.evidence.reverse();

    const second = calculateDeliveryHealth(permutedInput);
    expect(second).toEqual(first);
  });

  it("changes freshness, completion window inclusion, and forecast dates when referenceDate shifts", () => {
    const base = makeHealthyFixture(BASE_REF);
    const earlier = calculateDeliveryHealth(base);
    expect(earlier.evidenceQuality.freshness).toBe("FRESH");
    expect(earlier.measurements.completions.completedTaskCount).toBe(8);

    // Move referenceDate forward by 25 days: completions at 1..8 days before BASE_REF
    // become 26..33 days old, so only 3 fall inside the 28-day window.
    const laterRef = daysAhead(25, BASE_REF);
    const later = calculateDeliveryHealth({ ...base, referenceDate: laterRef });

    expect(later.referenceDate).toBe(laterRef.toISOString());
    expect(later.evidenceQuality.freshness).toBe("STALE");
    expect(later.measurements.completions.completedTaskCount).toBe(3);
    expect(later.forecast.confidence).toBe("MEDIUM");
    expect(later.forecast.p50!.getTime()).toBeGreaterThan(earlier.forecast.p50!.getTime());
    expect(later.riskFactors.some((r) => r.code === "STALE_EVIDENCE")).toBe(true);
  });

  it("clearly distinguishes measured facts from heuristic estimates", () => {
    const input = makeHealthyFixture(BASE_REF);
    input.completions = []; // Remove completion history to force fallback velocity
    const result = calculateDeliveryHealth(input);

    expect(result.measurements.kind).toBe("MEASURED_FACTS");
    expect(result.health.kind).toBe("HEURISTIC_ESTIMATE");
    expect(result.forecast.kind).toBe("FORECAST_ESTIMATE");
    expect(result.drift.kind).toBe("FORECAST_ESTIMATE");

    // Measured velocity is null when no completions were observed, while forecast records its fallback velocity
    expect(result.measurements.completions.completedTaskCount).toBe(0);
    expect(result.measurements.completions.observedVelocityTasksPerWeek).toBeNull();
    expect(result.forecast.velocityTasksPerWeek).toBe(2); // fallback = 8 completed / 4 weeks
    expect(result.forecast.velocitySource).toBe("FALLBACK_COMPLETED_COUNT");
    expect(result.forecast.assumptions.some((a) => a.includes("falls back"))).toBe(true);
  });

  it("identifies concrete evidence and applied assumptions without claiming unused fallbacks", () => {
    const result = calculateDeliveryHealth(makeHealthyFixture(BASE_REF));

    expect(result.forecast.status).toBe("AVAILABLE");
    expect(result.forecast.confidence).toBe("HIGH");
    expect(result.forecast.evidence.completionSamples).toMatchObject({
      count: 8,
      windowDays: COMPLETION_WINDOW_DAYS,
      usedForVelocity: true,
    });
    expect(result.forecast.evidence.taskDurations).toEqual({
      openTasks: 3,
      withSavedPlanDuration: 3,
      usingDefaultFallback: 0,
      defaultDurationDays: DEFAULT_TASK_DURATION_DAYS,
    });
    expect(result.forecast.evidence.externalEvidence).toMatchObject({
      count: 9,
      tasksWithEvidenceCount: 9,
      verifiedTaskCount: 9,
      freshness: "FRESH",
      staleTaskCount: 0,
      conflictCount: 0,
    });
    expect(result.forecast.assumptions.some((a) => a.includes("falls back to max"))).toBe(false);
    expect(result.forecast.assumptions.some((a) => a.includes("lack a saved execution-plan duration"))).toBe(false);
    expect(result.limitations.length).toBeGreaterThan(0);
  });

  it("handles completely empty project (missing tasks) as UNAVAILABLE", () => {
    const result = calculateDeliveryHealth({
      project: { id: "empty-proj", name: "Empty" },
      referenceDate: BASE_REF,
      tasks: [],
      edges: [],
      completions: [],
      baselinePlannedEnds: [],
      truths: [],
      evidence: [],
    });

    expect(result.forecast.status).toBe("UNAVAILABLE");
    expect(result.forecast.p50).toBeNull();
    expect(result.forecast.p85).toBeNull();
    expect(result.forecast.p50BusinessDays).toBeNull();
    expect(result.forecast.p85BusinessDays).toBeNull();
    expect(result.forecast.velocityTasksPerWeek).toBeNull();
    expect(result.forecast.velocitySource).toBe("UNAVAILABLE");
    expect(result.forecast.confidence).toBe("UNAVAILABLE");
    expect(result.forecast.confidenceDetails.score).toBe(0);
    expect(result.measurements.evidence.averageTruthConfidence).toBeNull();
    expect(result.measurements.evidence.evidenceCoverage).toBeNull();
    expect(result.evidenceQuality.status).toBe("MISSING");
    expect(result.evidenceQuality.freshness).toBe("MISSING");
    expect(result.drift.status).toBe("NO_BASELINE");
    expect(result.riskFactors.map((r) => r.code)).toContain("NO_PROJECT_TASKS");
  });

  it("handles missing completion history, missing external evidence, and missing plan durations explicitly", () => {
    const result = calculateDeliveryHealth({
      project: { id: "sparse-proj", name: "Sparse" },
      referenceDate: BASE_REF,
      tasks: [
        {
          id: "t1",
          title: "Unplanned task",
          status: "TODO",
          completed: false,
          createdAt: daysAgo(3, BASE_REF),
          updatedAt: daysAgo(1, BASE_REF),
          dueDate: null,
          plannedDurationDays: null,
          plannedEnd: null,
        },
      ],
      edges: [],
      completions: [],
      baselinePlannedEnds: [],
      truths: [],
      evidence: [],
    });

    expect(result.forecast.status).toBe("LOW_CONFIDENCE");
    expect(result.forecast.confidence).toBe("LOW");
    expect(result.forecast.velocitySource).toBe("FALLBACK_MINIMUM_FLOOR");
    expect(result.forecast.velocityTasksPerWeek).toBe(0.25);
    expect(result.measurements.completions.observedVelocityTasksPerWeek).toBeNull();
    expect(result.measurements.evidence.averageTruthConfidence).toBeNull();
    expect(result.evidenceQuality.status).toBe("MISSING");
    expect(result.evidenceQuality.missing.hasCompletionHistory).toBe(false);
    expect(result.evidenceQuality.missing.hasExternalEvidence).toBe(false);
    expect(result.evidenceQuality.missing.tasksWithoutSavedDurationCount).toBe(1);
    expect(result.riskFactors.map((r) => r.code)).toEqual(
      expect.arrayContaining(["LOW_FORECAST_SAMPLE", "MISSING_EXTERNAL_EVIDENCE"]),
    );
    expect(result.forecast.assumptions.some((a) => a.includes("assume 3 business days"))).toBe(true);
  });

  it("treats stale evidence (> 14 days) as STALE/MIXED and caps confidence", () => {
    const input = makeHealthyFixture(BASE_REF);
    // Boundary: exactly 14 days ago is NOT stale (< staleCutoffMs), 15 days ago IS stale
    input.evidence = input.evidence.map((item) => ({
      ...item,
      capturedAt: daysAgo(STALE_THRESHOLD_DAYS + 1, BASE_REF),
    }));
    const staleResult = calculateDeliveryHealth(input);
    expect(staleResult.evidenceQuality.freshness).toBe("STALE");
    expect(staleResult.evidenceQuality.stale.staleEvidenceCount).toBe(input.evidence.length);
    expect(staleResult.forecast.confidence).toBe("MEDIUM");
    expect(staleResult.forecast.confidenceDetails.downgradeReasons.some((r) => r.includes("stale"))).toBe(true);
    expect(staleResult.riskFactors.some((r) => r.code === "STALE_EVIDENCE")).toBe(true);

    // Mixed: one fresh item, rest stale
    input.evidence[0] = { ...input.evidence[0]!, capturedAt: daysAgo(1, BASE_REF) };
    const mixedResult = calculateDeliveryHealth(input);
    expect(mixedResult.evidenceQuality.freshness).toBe("MIXED");
    expect(mixedResult.forecast.confidence).toBe("MEDIUM");
    expect(mixedResult.riskFactors.some((r) => r.code === "STALE_EVIDENCE")).toBe(true);

    // Exact 14-day boundary is still treated as fresh (not strictly older than 14 days)
    const boundaryInput = makeHealthyFixture(BASE_REF);
    boundaryInput.evidence = boundaryInput.evidence.map((item) => ({
      ...item,
      capturedAt: daysAgo(STALE_THRESHOLD_DAYS, BASE_REF),
    }));
    const boundaryResult = calculateDeliveryHealth(boundaryInput);
    expect(boundaryResult.evidenceQuality.freshness).toBe("FRESH");
    expect(boundaryResult.forecast.confidence).toBe("HIGH");
  });

  it("excludes future-dated evidence beyond referenceDate and records excludedFutureObservationCount", () => {
    const input = makeHealthyFixture(BASE_REF);
    input.evidence.push({
      id: "ev-future",
      taskId: "open-2",
      evidenceType: "COMMIT_PUSHED",
      observedStatus: "IN_PROGRESS",
      confidence: 0.9,
      capturedAt: daysAhead(2, BASE_REF),
    });

    const result = calculateDeliveryHealth(input);
    expect(result.measurements.evidence.excludedFutureObservationCount).toBe(1);
    expect(result.measurements.evidence.observationCount).toBe(9);
  });

  it("preserves conflicting truth, declared-vs-observed mismatches, and competing raw signals without picking one", () => {
    const input = makeHealthyFixture(BASE_REF);
    // 1. Reconciled CONFLICT on open-1
    input.truths = input.truths.map((t) =>
      t.taskId === "open-1"
        ? { ...t, observedStatus: "CONFLICT", confidence: 0.5, explanation: "CI failed vs PR approved" }
        : t,
    );
    // 2. Declared DONE vs observed AT_RISK mismatch on done-1
    input.truths = input.truths.map((t) =>
      t.taskId === "done-1"
        ? { ...t, observedStatus: "AT_RISK", confidence: 0.85, explanation: "Deploy failed" }
        : t,
    );
    // 3. Competing raw signals on open-2 (without reconciled truth conflict)
    input.evidence.push(
      {
        id: "ev-open2-a",
        taskId: "open-2",
        evidenceType: "PULL_REQUEST_MERGED",
        observedStatus: "PARTIALLY_COMPLETE",
        confidence: 0.9,
        capturedAt: daysAgo(1, BASE_REF),
      },
      {
        id: "ev-open2-b",
        taskId: "open-2",
        evidenceType: "CI_FAILED",
        observedStatus: "AT_RISK",
        confidence: 0.9,
        capturedAt: daysAgo(1, BASE_REF),
      },
    );

    const result = calculateDeliveryHealth(input);
    expect(result.evidenceQuality.status).toBe("CONFLICTED");
    expect(result.evidenceQuality.conflicts.count).toBe(3);
    expect(result.evidenceQuality.conflicts.items.map((i) => i.reason).sort()).toEqual([
      "COMPETING_EVIDENCE_SIGNALS",
      "DECLARED_OBSERVED_MISMATCH",
      "TRUTH_CONFLICT",
    ]);
    expect(result.forecast.confidence).toBe("LOW");
    expect(result.forecast.confidenceDetails.score).toBeLessThanOrEqual(0.3);
    expect(result.forecast.status).toBe("LOW_CONFIDENCE");
    expect(result.riskFactors.some((r) => r.code === "CONFLICTING_EVIDENCE")).toBe(true);
  });

  it("caps confidence when the dependency graph has a cycle or all open tasks lack durations", () => {
    const cyclic = makeHealthyFixture(BASE_REF);
    cyclic.edges.push({ from: "open-3", to: "open-1", type: "FINISH_TO_START" });
    const cyclicResult = calculateDeliveryHealth(cyclic);

    expect(cyclicResult.measurements.dependencies.graphValid).toBe(false);
    expect(cyclicResult.forecast.confidence).toBe("LOW");
    expect(cyclicResult.riskFactors.some((r) => r.code === "INVALID_DEPENDENCY_GRAPH")).toBe(true);

    const missingDurations = makeHealthyFixture(BASE_REF);
    missingDurations.tasks = missingDurations.tasks.map((t) => ({ ...t, plannedDurationDays: null }));
    const missingDurationResult = calculateDeliveryHealth(missingDurations);
    expect(missingDurationResult.forecast.confidence).toBe("MEDIUM");
    expect(missingDurationResult.forecast.evidence.taskDurations.usingDefaultFallback).toBe(3);
  });

  it("handles completed projects, malformed values, unknown edges, and invalid referenceDate safely", () => {
    // All tasks completed
    const allDone = makeHealthyFixture(BASE_REF);
    allDone.tasks = allDone.tasks.filter((t) => t.completed);
    allDone.edges = [];
    const doneResult = calculateDeliveryHealth(allDone);
    expect(doneResult.forecast.status).toBe("COMPLETE");
    expect(doneResult.forecast.p50BusinessDays).toBe(0);
    expect(doneResult.forecast.p85BusinessDays).toBe(0);
    expect(doneResult.forecast.p50!.toISOString()).toBe(BASE_REF.toISOString());
    expect(doneResult.drift.status).toBe("ON_TRACK");

    // Malformed durations, invalid due date, unknown edge endpoints
    const malformed = makeHealthyFixture(BASE_REF);
    malformed.tasks[8]!.plannedDurationDays = Number.NaN;
    malformed.tasks[9]!.plannedDurationDays = -4;
    malformed.tasks[8]!.dueDate = new Date("invalid");
    malformed.edges.push({ from: "ghost-a", to: "ghost-b", type: "FINISH_TO_START" });
    const malformedResult = calculateDeliveryHealth(malformed);
    expect(malformedResult.measurements.dependencies.graphValid).toBe(true);
    expect(malformedResult.measurements.dependencies.edgeCount).toBe(2);
    expect(malformedResult.forecast.evidence.taskDurations.usingDefaultFallback).toBe(2);

    // Invalid referenceDate throws explicitly
    expect(() =>
      calculateDeliveryHealth({ ...makeHealthyFixture(BASE_REF), referenceDate: new Date("invalid") }),
    ).toThrow("Invalid referenceDate");
  });

  it("keeps confidence bounded in [0, 1] and computes baseline drift accurately", () => {
    const onTrack = calculateDeliveryHealth(makeHealthyFixture(BASE_REF));
    expect(onTrack.forecast.confidenceDetails.score).toBeGreaterThanOrEqual(0);
    expect(onTrack.forecast.confidenceDetails.score).toBeLessThanOrEqual(1);
    expect(onTrack.drift.status).toBe("ON_TRACK");

    const tightDeadline = makeHealthyFixture(BASE_REF);
    tightDeadline.baselinePlannedEnds = [daysAhead(1, BASE_REF)];
    const atRisk = calculateDeliveryHealth(tightDeadline);
    expect(atRisk.drift.status).toBe("AT_RISK");
    expect(atRisk.drift.p50Days).toBeGreaterThan(0);
    expect(atRisk.drift.p85Days).toBeGreaterThanOrEqual(atRisk.drift.p50Days!);
  });
});
