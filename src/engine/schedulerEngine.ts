import type {
  ConflictType,
  Machine,
  MachineUtilizationMetric,
  OrderStatus,
  PlantDataset,
  ProductionOrder,
  ScheduledOrderResult,
  ScheduleSimulationResult,
  SchedulingHeuristic,
  SimulationScenario,
  TimelineSegment,
  ValidationIssue,
} from '../types/production';
import {
  allocateWorkingSegments,
  buildMachineWorkingSegments,
  EPS,
  findNextWorkingHour,
  round2,
  type SegmentAllocation,
  type WorkingSegment,
} from './calendar';
import {
  evaluateMaterialReadyHour,
  initializeMaterialLedger,
  type MaterialRuntimeState,
  reserveOrderMaterials,
  summarizeMaterialLedger,
} from './materialLedger';
import { generateResolutionSuggestions } from './resolutionSuggestions';
import { validatePlantDataset, validateScenario } from './validators';

const URGENCY_SLACK_HOURS = 2.5;
const CRITICAL_PRIORITY_SLACK_HOURS = 4.5;

interface MachineRuntimeState {
  spec: Machine;
  nextAvailableHour: number;
  workingSegments: WorkingSegment[];
  downtimeHours: number;
  busyHours: number;
  regularHoursUsed: number;
  overtimeHoursUsed: number;
  queuePressureHours: number;
  lastProductName: string | null;
  lastProductFamily: string | null;
  assignedOrderCount: number;
  lateOrderCount: number;
}

interface EvaluatedCandidate {
  order: ProductionOrder;
  effectiveSetupMinutes: number;
  setupHours: number;
  runtimeHours: number;
  totalDuration: number;
  allocation: SegmentAllocation;
  slackHours: number;
  criticalRatio: number;
}

function getEffectiveSetupMinutes(
  order: ProductionOrder,
  lastProductName: string | null,
  lastProductFamily: string | null
): number {
  if (!lastProductName) return order.setupMinutes;
  if (lastProductName === order.productName) return 0;
  if (lastProductFamily && lastProductFamily === order.productFamily) {
    return Math.round(order.setupMinutes * 0.5);
  }
  return order.setupMinutes;
}

function isMachineCompatible(order: ProductionOrder, machineId: string): boolean {
  if (!order.compatibleMachineIds || order.compatibleMachineIds.length === 0) return true;
  return order.compatibleMachineIds.includes(machineId);
}

function sortCandidatesByHeuristic(
  candidates: EvaluatedCandidate[],
  heuristic: SchedulingHeuristic
): EvaluatedCandidate[] {
  const hasUrgentCandidate = candidates.some(
    (c) =>
      c.slackHours <= URGENCY_SLACK_HOURS ||
      (c.order.priority >= 5 && c.slackHours <= CRITICAL_PRIORITY_SLACK_HOURS)
  );

  return [...candidates].sort((a, b) => {
    if (heuristic === 'EDD') {
      if (Math.abs(a.order.dueHour - b.order.dueHour) > EPS) return a.order.dueHour - b.order.dueHour;
      if (a.order.priority !== b.order.priority) return b.order.priority - a.order.priority;
      return a.order.orderCode.localeCompare(b.order.orderCode);
    }

    if (heuristic === 'CR_SLACK') {
      if (Math.abs(a.criticalRatio - b.criticalRatio) > EPS) return a.criticalRatio - b.criticalRatio;
      if (Math.abs(a.slackHours - b.slackHours) > EPS) return a.slackHours - b.slackHours;
      if (a.order.priority !== b.order.priority) return b.order.priority - a.order.priority;
      return a.order.orderCode.localeCompare(b.order.orderCode);
    }

    if (hasUrgentCandidate) {
      const aUrgent =
        a.slackHours <= URGENCY_SLACK_HOURS ||
        (a.order.priority >= 5 && a.slackHours <= CRITICAL_PRIORITY_SLACK_HOURS);
      const bUrgent =
        b.slackHours <= URGENCY_SLACK_HOURS ||
        (b.order.priority >= 5 && b.slackHours <= CRITICAL_PRIORITY_SLACK_HOURS);
      if (aUrgent !== bUrgent) return aUrgent ? -1 : 1;
      if (aUrgent && bUrgent) {
        if (Math.abs(a.order.dueHour - b.order.dueHour) > EPS) return a.order.dueHour - b.order.dueHour;
        if (a.order.priority !== b.order.priority) return b.order.priority - a.order.priority;
      }
    }

    if (a.effectiveSetupMinutes !== b.effectiveSetupMinutes) {
      return a.effectiveSetupMinutes - b.effectiveSetupMinutes;
    }
    if (Math.abs(a.order.dueHour - b.order.dueHour) > EPS) return a.order.dueHour - b.order.dueHour;
    if (a.order.priority !== b.order.priority) return b.order.priority - a.order.priority;
    return a.order.orderCode.localeCompare(b.order.orderCode);
  });
}

function initializeMachineStates(
  dataset: PlantDataset,
  scenario: SimulationScenario
): Map<string, MachineRuntimeState> {
  const machineStates = new Map<string, MachineRuntimeState>();
  for (const machine of dataset.machines) {
    const calendar = buildMachineWorkingSegments(
      machine,
      dataset.shifts,
      scenario.machineDowntimes,
      scenario.shiftHoursOverride,
      scenario.maxOvertimeHoursOverride
    );
    const initialWorkingHour =
      findNextWorkingHour(calendar.segments, machine.initialAvailableHour) ?? machine.initialAvailableHour;

    machineStates.set(machine.id, {
      spec: machine,
      nextAvailableHour: initialWorkingHour,
      workingSegments: calendar.segments,
      downtimeHours: calendar.downtimeHours,
      busyHours: 0,
      regularHoursUsed: 0,
      overtimeHoursUsed: 0,
      queuePressureHours: 0,
      lastProductName: null,
      lastProductFamily: null,
      assignedOrderCount: 0,
      lateOrderCount: 0,
    });
  }
  return machineStates;
}

function buildBlockedOrderResult(
  order: ProductionOrder,
  status: 'BLOCKED_MATERIAL' | 'CAPACITY_OVERFLOW',
  shortfallQty: number,
  cascadeExplanation: string
): ScheduledOrderResult {
  return {
    order,
    assignedMachineId: null,
    assignedMachineName: null,
    status,
    startHour: null,
    endHour: null,
    effectiveSetupMinutes: order.setupMinutes,
    setupHours: round2(order.setupMinutes / 60),
    runtimeHours: round2((order.batchSize * order.unitsPerBatch * order.runtimeMinutesPerUnit) / 60),
    regularHoursUsed: 0,
    overtimeHoursUsed: 0,
    downtimeInterruptionHours: 0,
    slackHours: null,
    latenessHours: 0,
    materialWaitHours: 0,
    shortfallQty: round2(shortfallQty),
    conflicts: [status === 'BLOCKED_MATERIAL' ? 'MATERIAL_SHORTAGE' : 'SHIFT_CAPACITY_EXCEEDED'],
    cascadeExplanation,
    segments: [],
  };
}

function pruneUnreachableMaterialOrders(
  unscheduled: Map<string, ProductionOrder>,
  materialLedger: Map<string, MaterialRuntimeState>,
  scheduledResults: ScheduledOrderResult[]
): void {
  const blockedIds: string[] = [];
  for (const [orderId, order] of unscheduled.entries()) {
    const matCheck = evaluateMaterialReadyHour(order, 0, materialLedger);
    if (Number.isFinite(matCheck.readyHour)) continue;

    blockedIds.push(orderId);
    const totalShortfall = matCheck.shortfallByMaterial.reduce((acc, s) => acc + s.shortfall, 0);
    for (const item of matCheck.shortfallByMaterial) {
      const mat = materialLedger.get(item.materialId);
      if (mat) {
        mat.shortageQty = round2(mat.shortageQty + item.shortfall);
        mat.delayedOrderCodes.add(order.orderCode);
      }
    }
    scheduledResults.push(
      buildBlockedOrderResult(
        order,
        'BLOCKED_MATERIAL',
        totalShortfall,
        `Blocked: insufficient material supply even after scheduled restock (short ${round2(totalShortfall)} units).`
      )
    );
  }
  for (const id of blockedIds) {
    unscheduled.delete(id);
  }
}

function selectEarliestMachine(
  machineStates: Map<string, MachineRuntimeState>,
  unscheduled: Map<string, ProductionOrder>
): MachineRuntimeState | null {
  let selected: MachineRuntimeState | null = null;
  for (const mState of machineStates.values()) {
    const hasCompatible = Array.from(unscheduled.values()).some((o) => isMachineCompatible(o, mState.spec.id));
    if (!hasCompatible) continue;

    if (
      !selected ||
      mState.nextAvailableHour < selected.nextAvailableHour - EPS ||
      (Math.abs(mState.nextAvailableHour - selected.nextAvailableHour) <= EPS &&
        mState.spec.id < selected.spec.id)
    ) {
      selected = mState;
    }
  }
  return selected;
}

function buildScheduledResult(
  chosen: EvaluatedCandidate,
  machine: MachineRuntimeState,
  materialWaitHours: number
): ScheduledOrderResult {
  const { order, allocation, effectiveSetupMinutes, setupHours, runtimeHours } = chosen;
  const slackHours = round2(order.dueHour - allocation.endHour);
  const latenessHours = Math.max(0, round2(allocation.endHour - order.dueHour));
  const isLate = latenessHours > 0.01;

  const conflicts: ConflictType[] = [];
  if (isLate) conflicts.push('DUE_DATE_SLIP');
  if (allocation.overtimeHoursUsed > EPS) conflicts.push('OVERTIME_REQUIRED');
  if (allocation.exceededHorizon) conflicts.push('SHIFT_CAPACITY_EXCEEDED');
  if (materialWaitHours > EPS) conflicts.push('MATERIAL_RESTOCK_WAIT');
  if (allocation.downtimeInterruptionHours > EPS) conflicts.push('DOWNTIME_DELAY');

  const status: OrderStatus = allocation.exceededHorizon
    ? 'CAPACITY_OVERFLOW'
    : isLate
      ? 'LATE'
      : 'ON_TIME';

  const reasons: string[] = [];
  if (materialWaitHours > EPS) reasons.push(`waited until ${materialWaitHours}h for material restock`);
  if (allocation.downtimeInterruptionHours > EPS) {
    reasons.push(`paused ${round2(allocation.downtimeInterruptionHours)}h across shift break/downtime`);
  }
  if (allocation.overtimeHoursUsed > EPS) reasons.push(`used ${allocation.overtimeHoursUsed}h overtime`);
  if (allocation.exceededHorizon) reasons.push('exceeded scheduled shift horizon');
  if (isLate) reasons.push(`slipped past ${order.dueHour}h due window by ${latenessHours}h`);

  const cascadeExplanation =
    reasons.length > 0
      ? `${machine.spec.name} (${allocation.startHour}h–${allocation.endHour}h): ${reasons.join('; ')}.`
      : `${machine.spec.name} (${allocation.startHour}h–${allocation.endHour}h) finished with ${slackHours}h slack.`;

  return {
    order,
    assignedMachineId: machine.spec.id,
    assignedMachineName: machine.spec.name,
    status,
    startHour: allocation.startHour,
    endHour: allocation.endHour,
    effectiveSetupMinutes,
    setupHours: round2(setupHours),
    runtimeHours: round2(runtimeHours),
    regularHoursUsed: allocation.regularHoursUsed,
    overtimeHoursUsed: allocation.overtimeHoursUsed,
    downtimeInterruptionHours: allocation.downtimeInterruptionHours,
    slackHours,
    latenessHours,
    materialWaitHours,
    shortfallQty: 0,
    conflicts,
    cascadeExplanation,
    segments: allocation.segments,
  };
}

function computeMachineMetrics(
  machineStates: Map<string, MachineRuntimeState>,
  dataset: PlantDataset,
  timelineSegments: TimelineSegment[]
): { metrics: MachineUtilizationMetric[]; bottleneckMachineId: string | null } {
  const day1ShiftIndices = new Set(
    dataset.shifts.filter((s) => s.windowStartHour < 24).map((s) => s.shiftIndex)
  );

  const raw: MachineUtilizationMetric[] = Array.from(machineStates.values()).map((mState) => {
    const calendarHours = mState.workingSegments.reduce((acc, s) => acc + (s.endHour - s.startHour), 0);
    const utilizationPct = calendarHours > EPS ? round2(Math.min(100, (mState.busyHours / calendarHours) * 100)) : 0;

    let day1PeakLoadPct = 0;
    for (const shiftIdx of day1ShiftIndices) {
      const shiftCal = mState.workingSegments
        .filter((s) => s.shiftIndex === shiftIdx)
        .reduce((acc, s) => acc + (s.endHour - s.startHour), 0);
      if (shiftCal <= EPS) continue;
      const shiftBusy = timelineSegments
        .filter((seg) => seg.machineId === mState.spec.id && seg.shiftIndex === shiftIdx)
        .reduce((acc, seg) => acc + (seg.endHour - seg.startHour), 0);
      day1PeakLoadPct = Math.max(day1PeakLoadPct, round2(Math.min(100, (shiftBusy / shiftCal) * 100)));
    }

    return {
      machineId: mState.spec.id,
      machineName: mState.spec.name,
      busyHours: mState.busyHours,
      regularHoursUsed: mState.regularHoursUsed,
      overtimeHoursUsed: mState.overtimeHoursUsed,
      downtimeHours: mState.downtimeHours,
      availableCalendarHours: round2(calendarHours),
      utilizationPct,
      day1PeakLoadPct,
      queuePressureHours: round2(mState.queuePressureHours),
      assignedOrderCount: mState.assignedOrderCount,
      lateOrderCount: mState.lateOrderCount,
      isBottleneck: false,
    };
  });

  let bottleneckMachineId: string | null = null;
  let highestScore = -1;
  for (const metric of raw) {
    const score = metric.utilizationPct + metric.lateOrderCount * 25 + metric.overtimeHoursUsed * 5;
    if (metric.assignedOrderCount > 0 && score > highestScore) {
      highestScore = score;
      bottleneckMachineId = metric.machineId;
    }
  }

  return {
    bottleneckMachineId,
    metrics: raw.map((m) => ({
      ...m,
      isBottleneck: m.machineId === bottleneckMachineId,
    })),
  };
}

function executeScheduleCore(
  dataset: PlantDataset,
  scenario: SimulationScenario,
  validationIssues: ValidationIssue[],
  includeSuggestions: boolean
): ScheduleSimulationResult {
  const allOrders: ProductionOrder[] = [...dataset.orders, ...scenario.injectedUrgentOrders];
  const materialLedger = initializeMaterialLedger(dataset.materials, scenario.materialAdjustments, allOrders);
  const machineStates = initializeMachineStates(dataset, scenario);

  const unscheduled = new Map<string, ProductionOrder>(allOrders.map((o) => [o.id, o]));
  const scheduledResults: ScheduledOrderResult[] = [];
  const allTimelineSegments: TimelineSegment[] = [];

  while (unscheduled.size > 0) {
    pruneUnreachableMaterialOrders(unscheduled, materialLedger, scheduledResults);
    if (unscheduled.size === 0) break;

    const selectedMachine = selectEarliestMachine(machineStates, unscheduled);
    if (!selectedMachine) {
      for (const order of unscheduled.values()) {
        scheduledResults.push(
          buildBlockedOrderResult(
            order,
            'CAPACITY_OVERFLOW',
            0,
            'No compatible production line available in current plant setup.'
          )
        );
      }
      break;
    }

    const currentHour = selectedMachine.nextAvailableHour;
    const compatible = Array.from(unscheduled.values()).filter((o) =>
      isMachineCompatible(o, selectedMachine.spec.id)
    );

    const readyNow: ProductionOrder[] = [];
    let earliestFutureReadyHour = Number.POSITIVE_INFINITY;
    for (const cand of compatible) {
      const matStatus = evaluateMaterialReadyHour(cand, currentHour, materialLedger);
      if (matStatus.readyHour <= currentHour + EPS) {
        readyNow.push(cand);
      } else if (Number.isFinite(matStatus.readyHour)) {
        earliestFutureReadyHour = Math.min(earliestFutureReadyHour, matStatus.readyHour);
      }
    }

    if (readyNow.length === 0) {
      selectedMachine.nextAvailableHour =
        findNextWorkingHour(selectedMachine.workingSegments, earliestFutureReadyHour) ??
        earliestFutureReadyHour;
      continue;
    }

    const evaluatedCandidates: EvaluatedCandidate[] = readyNow.map((order) => {
      const effectiveSetupMinutes = getEffectiveSetupMinutes(
        order,
        selectedMachine.lastProductName,
        selectedMachine.lastProductFamily
      );
      const setupHours = effectiveSetupMinutes / 60;
      const runtimeHours =
        (order.batchSize * order.unitsPerBatch * order.runtimeMinutesPerUnit) /
        60 /
        selectedMachine.spec.capacityFactor;
      const totalDuration = setupHours + runtimeHours;
      const allocation = allocateWorkingSegments(
        order,
        selectedMachine.spec.id,
        selectedMachine.workingSegments,
        currentHour,
        totalDuration
      );
      return {
        order,
        effectiveSetupMinutes,
        setupHours,
        runtimeHours,
        totalDuration,
        allocation,
        slackHours: order.dueHour - allocation.endHour,
        criticalRatio: (order.dueHour - currentHour) / Math.max(0.05, totalDuration),
      };
    });

    const chosen = sortCandidatesByHeuristic(evaluatedCandidates, scenario.heuristic)[0];
    const materialWaitHours = reserveOrderMaterials(
      chosen.order,
      chosen.allocation.startHour,
      materialLedger
    );
    const result = buildScheduledResult(chosen, selectedMachine, materialWaitHours);
    scheduledResults.push(result);
    allTimelineSegments.push(...chosen.allocation.segments);

    const busyAdded = round2(chosen.allocation.regularHoursUsed + chosen.allocation.overtimeHoursUsed);
    selectedMachine.busyHours = round2(selectedMachine.busyHours + busyAdded);
    selectedMachine.regularHoursUsed = round2(
      selectedMachine.regularHoursUsed + chosen.allocation.regularHoursUsed
    );
    selectedMachine.overtimeHoursUsed = round2(
      selectedMachine.overtimeHoursUsed + chosen.allocation.overtimeHoursUsed
    );
    selectedMachine.queuePressureHours = round2(
      selectedMachine.queuePressureHours +
        Math.max(0, chosen.allocation.startHour - selectedMachine.spec.initialAvailableHour) +
        result.latenessHours
    );
    selectedMachine.assignedOrderCount += 1;
    if (result.status === 'LATE' || result.status === 'CAPACITY_OVERFLOW') {
      selectedMachine.lateOrderCount += 1;
    }
    selectedMachine.lastProductName = chosen.order.productName;
    selectedMachine.lastProductFamily = chosen.order.productFamily;
    selectedMachine.nextAvailableHour =
      findNextWorkingHour(selectedMachine.workingSegments, chosen.allocation.endHour) ??
      chosen.allocation.endHour;

    unscheduled.delete(chosen.order.id);
  }

  const { metrics: machineMetrics, bottleneckMachineId } = computeMachineMetrics(
    machineStates,
    dataset,
    allTimelineSegments
  );
  const { summaries: materialSummaries, bottleneckMaterialId } = summarizeMaterialLedger(materialLedger);

  const suggestions = includeSuggestions
    ? generateResolutionSuggestions(
        scheduledResults,
        machineMetrics,
        materialSummaries,
        dataset,
        scenario,
        (ds, sc) => executeScheduleCore(ds, sc, [], false).summary.totalLatenessHours
      )
    : [];

  const totalOrders = scheduledResults.length;
  const onTimeOrders = scheduledResults.filter((r) => r.status === 'ON_TIME').length;
  const lateOrders = scheduledResults.filter((r) => r.status === 'LATE').length;
  const blockedOrders = scheduledResults.filter(
    (r) => r.status === 'BLOCKED_MATERIAL' || r.status === 'CAPACITY_OVERFLOW'
  ).length;

  return {
    heuristic: scenario.heuristic,
    validationIssues,
    scheduledOrders: scheduledResults,
    timelineSegments: allTimelineSegments,
    machineMetrics,
    materialSummaries,
    bottleneckMachineId,
    bottleneckMaterialId,
    suggestions,
    summary: {
      totalOrders,
      scheduledOrders: totalOrders - blockedOrders,
      onTimeOrders,
      lateOrders,
      blockedOrders,
      onTimeRatePct: totalOrders > 0 ? round2((onTimeOrders / totalOrders) * 100) : 0,
      makespanHours: round2(scheduledResults.reduce((max, r) => Math.max(max, r.endHour ?? 0), 0)),
      totalSetupHours: round2(scheduledResults.reduce((acc, r) => acc + r.setupHours, 0)),
      totalOvertimeHours: round2(scheduledResults.reduce((acc, r) => acc + r.overtimeHoursUsed, 0)),
      totalLatenessHours: round2(scheduledResults.reduce((acc, r) => acc + r.latenessHours, 0)),
    },
  };
}

/**
 * Deterministic Multi-Constraint Production Scheduler & Conflict Engine.
 * Time Complexity: O(N^2 * (M + S)) | Space Complexity: O(N * S + M + R)
 */
export function runProductionSchedule(
  rawDataset: PlantDataset,
  rawScenario: SimulationScenario
): ScheduleSimulationResult {
  const datasetValidation = validatePlantDataset(rawDataset);
  const scenarioValidation = validateScenario(rawScenario, datasetValidation.sanitized);

  const validationIssues = [
    ...datasetValidation.errors,
    ...datasetValidation.warnings,
    ...scenarioValidation.errors,
    ...scenarioValidation.warnings,
  ];

  return executeScheduleCore(
    datasetValidation.sanitized,
    scenarioValidation.sanitized,
    validationIssues,
    true
  );
}
