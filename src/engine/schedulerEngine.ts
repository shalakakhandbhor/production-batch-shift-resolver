import type {
  ConflictType,
  Machine,
  MachineDowntimeWindow,
  MachineUtilizationMetric,
  MaterialLedgerSummary,
  OrderStatus,
  PlantDataset,
  ProductionOrder,
  RawMaterial,
  ResolutionSuggestion,
  ScheduledOrderResult,
  ScheduleSimulationResult,
  SchedulingHeuristic,
  ShiftDefinition,
  SimulationScenario,
  TimelineSegment,
  ValidationIssue,
} from '../types/production';
import { validatePlantDataset, validateScenario } from './validators';

const EPS = 1e-6;
const URGENCY_SLACK_HOURS = 2.5;
const CRITICAL_PRIORITY_SLACK_HOURS = 4.5;

interface WorkingSegment {
  startHour: number;
  endHour: number;
  shiftIndex: number;
  isOvertime: boolean;
}

interface SegmentAllocation {
  startHour: number;
  endHour: number;
  regularHoursUsed: number;
  overtimeHoursUsed: number;
  downtimeInterruptionHours: number;
  exceededHorizon: boolean;
  segments: TimelineSegment[];
}

interface MaterialRuntimeState {
  spec: RawMaterial;
  initialAvailableQty: number;
  restockQty: number;
  effectiveRestockEtaHour: number;
  remainingBeforeRestock: number;
  totalRemaining: number;
  totalRequiredQty: number;
  totalConsumedQty: number;
  delayedOrderCodes: Set<string>;
  shortageQty: number;
}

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

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function subtractBlockedIntervals(
  segments: WorkingSegment[],
  blocked: Array<{ startHour: number; endHour: number }>
): WorkingSegment[] {
  if (blocked.length === 0) return segments;

  const sortedBlocked = [...blocked].sort((a, b) => a.startHour - b.startHour);
  let current = [...segments];

  for (const blk of sortedBlocked) {
    const next: WorkingSegment[] = [];
    for (const seg of current) {
      if (blk.endHour <= seg.startHour + EPS || blk.startHour >= seg.endHour - EPS) {
        next.push(seg);
        continue;
      }
      if (blk.startHour > seg.startHour + EPS) {
        next.push({ ...seg, endHour: blk.startHour });
      }
      if (blk.endHour < seg.endHour - EPS) {
        next.push({ ...seg, startHour: blk.endHour });
      }
    }
    current = next;
  }

  return current.filter((seg) => seg.endHour - seg.startHour > EPS);
}

function buildMachineWorkingSegments(
  machine: Machine,
  shifts: ShiftDefinition[],
  downtimes: MachineDowntimeWindow[],
  shiftHoursOverride: number | null,
  maxOvertimeHoursOverride: number | null
): { segments: WorkingSegment[]; downtimeHours: number; totalCalendarHours: number } {
  const rawSegments: WorkingSegment[] = [];

  for (let i = 0; i < shifts.length; i++) {
    const shift = shifts[i];
    const nextShiftStart = i + 1 < shifts.length ? shifts[i + 1].windowStartHour : Number.POSITIVE_INFINITY;

    const baseRegular = shiftHoursOverride ?? Math.min(shift.regularHours, machine.shiftHours);
    const maxSlotBeforeNextShift = Math.max(0, nextShiftStart - shift.windowStartHour);
    const regularHours = Math.min(baseRegular, maxSlotBeforeNextShift);

    const baseOvertime = maxOvertimeHoursOverride ?? Math.min(shift.maxOvertimeHours, machine.maxOvertimeHours);
    const remainingSlotForOvertime = Math.max(0, maxSlotBeforeNextShift - regularHours);
    const overtimeHours = Math.min(baseOvertime, remainingSlotForOvertime);

    if (regularHours > EPS) {
      rawSegments.push({
        startHour: shift.windowStartHour,
        endHour: shift.windowStartHour + regularHours,
        shiftIndex: shift.shiftIndex,
        isOvertime: false,
      });
    }

    if (overtimeHours > EPS) {
      rawSegments.push({
        startHour: shift.windowStartHour + regularHours,
        endHour: shift.windowStartHour + regularHours + overtimeHours,
        shiftIndex: shift.shiftIndex,
        isOvertime: true,
      });
    }
  }

  const machineDowntimes = downtimes.filter((d) => d.machineId === machine.id);
  const filteredSegments = subtractBlockedIntervals(rawSegments, machineDowntimes);

  const rawHours = rawSegments.reduce((acc, s) => acc + (s.endHour - s.startHour), 0);
  const availableHours = filteredSegments.reduce((acc, s) => acc + (s.endHour - s.startHour), 0);

  return {
    segments: filteredSegments,
    downtimeHours: Math.max(0, round2(rawHours - availableHours)),
    totalCalendarHours: round2(availableHours),
  };
}

function findNextWorkingHour(segments: WorkingSegment[], cursorHour: number): number | null {
  for (const seg of segments) {
    if (seg.endHour > cursorHour + EPS) {
      return Math.max(cursorHour, seg.startHour);
    }
  }
  return null;
}

function allocateWorkingSegments(
  order: ProductionOrder,
  machineId: string,
  segments: WorkingSegment[],
  earliestStartHour: number,
  durationHours: number
): SegmentAllocation {
  let remaining = durationHours;
  let actualStart: number | null = null;
  let cursor = earliestStartHour;
  let regularHoursUsed = 0;
  let overtimeHoursUsed = 0;
  let lastEnd = earliestStartHour;
  const allocated: TimelineSegment[] = [];

  for (const seg of segments) {
    if (remaining <= EPS) break;
    if (seg.endHour <= cursor + EPS) continue;

    const segStart = Math.max(cursor, seg.startHour);
    if (actualStart === null) {
      actualStart = segStart;
    }

    const availableInSeg = seg.endHour - segStart;
    const consume = Math.min(remaining, availableInSeg);
    const segEnd = segStart + consume;

    allocated.push({
      orderId: order.id,
      orderCode: order.orderCode,
      productName: order.productName,
      machineId,
      shiftIndex: seg.shiftIndex,
      startHour: round2(segStart),
      endHour: round2(segEnd),
      isOvertime: seg.isOvertime,
    });

    if (seg.isOvertime) {
      overtimeHoursUsed += consume;
    } else {
      regularHoursUsed += consume;
    }

    remaining -= consume;
    cursor = segEnd;
    lastEnd = segEnd;
  }

  const exceededHorizon = remaining > EPS;
  if (actualStart === null) {
    actualStart = earliestStartHour;
  }

  const endHour = exceededHorizon ? lastEnd + remaining : lastEnd;
  const totalSpan = Math.max(0, endHour - actualStart);
  const downtimeInterruptionHours = Math.max(0, totalSpan - durationHours);

  return {
    startHour: round2(actualStart),
    endHour: round2(endHour),
    regularHoursUsed: round2(regularHoursUsed),
    overtimeHoursUsed: round2(overtimeHoursUsed),
    downtimeInterruptionHours: round2(downtimeInterruptionHours),
    exceededHorizon,
    segments: allocated,
  };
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

function getOrderMaterialNeeds(order: ProductionOrder): Map<string, number> {
  const totalUnits = order.batchSize * order.unitsPerBatch;
  const needs = new Map<string, number>();
  for (const req of order.materialRequirements) {
    const qty = totalUnits * req.qtyPerUnit;
    if (qty > 0) {
      needs.set(req.materialId, (needs.get(req.materialId) ?? 0) + qty);
    }
  }
  return needs;
}

function evaluateMaterialReadyHour(
  order: ProductionOrder,
  atHour: number,
  ledger: Map<string, MaterialRuntimeState>
): { readyHour: number; shortfallByMaterial: Array<{ materialId: string; shortfall: number }> } {
  const needs = getOrderMaterialNeeds(order);
  let readyHour = atHour;
  const shortfallByMaterial: Array<{ materialId: string; shortfall: number }> = [];

  for (const [matId, qtyNeeded] of needs.entries()) {
    const mat = ledger.get(matId);
    if (!mat) {
      shortfallByMaterial.push({ materialId: matId, shortfall: qtyNeeded });
      readyHour = Number.POSITIVE_INFINITY;
      continue;
    }

    if (atHour >= mat.effectiveRestockEtaHour - EPS) {
      if (qtyNeeded > mat.totalRemaining + EPS) {
        shortfallByMaterial.push({ materialId: matId, shortfall: round2(qtyNeeded - mat.totalRemaining) });
        readyHour = Number.POSITIVE_INFINITY;
      }
    } else {
      if (qtyNeeded <= mat.remainingBeforeRestock + EPS) {
        // Covered by on-hand stock
      } else if (qtyNeeded <= mat.totalRemaining + EPS) {
        readyHour = Math.max(readyHour, mat.effectiveRestockEtaHour);
      } else {
        shortfallByMaterial.push({ materialId: matId, shortfall: round2(qtyNeeded - mat.totalRemaining) });
        readyHour = Number.POSITIVE_INFINITY;
      }
    }
  }

  return { readyHour, shortfallByMaterial };
}

function reserveOrderMaterials(
  order: ProductionOrder,
  atHour: number,
  ledger: Map<string, MaterialRuntimeState>
): void {
  const needs = getOrderMaterialNeeds(order);
  for (const [matId, qtyNeeded] of needs.entries()) {
    const mat = ledger.get(matId);
    if (!mat) continue;

    mat.totalConsumedQty = round2(mat.totalConsumedQty + qtyNeeded);
    mat.totalRemaining = Math.max(0, round2(mat.totalRemaining - qtyNeeded));
    if (atHour < mat.effectiveRestockEtaHour - EPS) {
      mat.remainingBeforeRestock = Math.max(0, round2(mat.remainingBeforeRestock - qtyNeeded));
    }
  }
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

/**
 * Core deterministic simulation pass shared across primary schedule execution and heuristic comparison.
 */
function executeScheduleCore(
  dataset: PlantDataset,
  scenario: SimulationScenario,
  validationIssues: ValidationIssue[],
  includeSuggestions: boolean
): ScheduleSimulationResult {
  const allOrders: ProductionOrder[] = [...dataset.orders, ...scenario.injectedUrgentOrders];

  const materialLedger = new Map<string, MaterialRuntimeState>();
  const adjustmentByMaterial = new Map(scenario.materialAdjustments.map((a) => [a.materialId, a]));

  for (const mat of dataset.materials) {
    const adj = adjustmentByMaterial.get(mat.id);
    const effectiveAvailable = round2(mat.availableQty * (adj ? adj.availableQtyMultiplier : 1));
    const effectiveEta = Math.max(0, round2(mat.restockEtaHour + (adj ? adj.delayHours : 0)));

    materialLedger.set(mat.id, {
      spec: mat,
      initialAvailableQty: effectiveAvailable,
      restockQty: mat.restockQty,
      effectiveRestockEtaHour: effectiveEta,
      remainingBeforeRestock: effectiveAvailable,
      totalRemaining: round2(effectiveAvailable + mat.restockQty),
      totalRequiredQty: 0,
      totalConsumedQty: 0,
      delayedOrderCodes: new Set<string>(),
      shortageQty: 0,
    });
  }

  for (const order of allOrders) {
    for (const [matId, qty] of getOrderMaterialNeeds(order).entries()) {
      const mat = materialLedger.get(matId);
      if (mat) {
        mat.totalRequiredQty = round2(mat.totalRequiredQty + qty);
      }
    }
  }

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

  const unscheduled = new Map<string, ProductionOrder>(allOrders.map((o) => [o.id, o]));
  const scheduledResults: ScheduledOrderResult[] = [];
  const allTimelineSegments: TimelineSegment[] = [];

  while (unscheduled.size > 0) {
    const permanentlyBlockedIds: string[] = [];
    for (const [orderId, order] of unscheduled.entries()) {
      const matCheck = evaluateMaterialReadyHour(order, 0, materialLedger);
      if (!Number.isFinite(matCheck.readyHour)) {
        permanentlyBlockedIds.push(orderId);
        const totalShortfall = matCheck.shortfallByMaterial.reduce((acc, s) => acc + s.shortfall, 0);
        for (const item of matCheck.shortfallByMaterial) {
          const mat = materialLedger.get(item.materialId);
          if (mat) {
            mat.shortageQty = round2(mat.shortageQty + item.shortfall);
            mat.delayedOrderCodes.add(order.orderCode);
          }
        }
        scheduledResults.push({
          order,
          assignedMachineId: null,
          assignedMachineName: null,
          status: 'BLOCKED_MATERIAL',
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
          shortfallQty: round2(totalShortfall),
          conflicts: ['MATERIAL_SHORTAGE'],
          cascadeExplanation: `Blocked: insufficient material supply even after scheduled restock (short ${round2(totalShortfall)} units).`,
          segments: [],
        });
      }
    }
    for (const id of permanentlyBlockedIds) {
      unscheduled.delete(id);
    }
    if (unscheduled.size === 0) break;

    let selectedMachine: MachineRuntimeState | null = null;
    for (const mState of machineStates.values()) {
      const hasCompatible = Array.from(unscheduled.values()).some((o) => isMachineCompatible(o, mState.spec.id));
      if (!hasCompatible) continue;

      if (
        !selectedMachine ||
        mState.nextAvailableHour < selectedMachine.nextAvailableHour - EPS ||
        (Math.abs(mState.nextAvailableHour - selectedMachine.nextAvailableHour) <= EPS &&
          mState.spec.id < selectedMachine.spec.id)
      ) {
        selectedMachine = mState;
      }
    }

    if (!selectedMachine) {
      for (const order of unscheduled.values()) {
        scheduledResults.push({
          order,
          assignedMachineId: null,
          assignedMachineName: null,
          status: 'CAPACITY_OVERFLOW',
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
          shortfallQty: 0,
          conflicts: ['SHIFT_CAPACITY_EXCEEDED'],
          cascadeExplanation: 'No compatible production line available in current plant setup.',
          segments: [],
        });
      }
      break;
    }

    const currentHour = selectedMachine.nextAvailableHour;
    const compatibleCandidates = Array.from(unscheduled.values()).filter((o) =>
      isMachineCompatible(o, selectedMachine.spec.id)
    );

    const readyNow: ProductionOrder[] = [];
    let earliestFutureReadyHour = Number.POSITIVE_INFINITY;

    for (const cand of compatibleCandidates) {
      const matStatus = evaluateMaterialReadyHour(cand, currentHour, materialLedger);
      if (matStatus.readyHour <= currentHour + EPS) {
        readyNow.push(cand);
      } else if (Number.isFinite(matStatus.readyHour)) {
        earliestFutureReadyHour = Math.min(earliestFutureReadyHour, matStatus.readyHour);
      }
    }

    if (readyNow.length === 0) {
      const nextWorkingAfterRestock =
        findNextWorkingHour(selectedMachine.workingSegments, earliestFutureReadyHour) ?? earliestFutureReadyHour;
      selectedMachine.nextAvailableHour = nextWorkingAfterRestock;
      continue;
    }

    const evaluatedCandidates: EvaluatedCandidate[] = readyNow.map((order) => {
      const effectiveSetupMinutes = getEffectiveSetupMinutes(
        order,
        selectedMachine.lastProductName,
        selectedMachine.lastProductFamily
      );
      const setupHours = effectiveSetupMinutes / 60;
      const totalUnits = order.batchSize * order.unitsPerBatch;
      const runtimeHours = (totalUnits * order.runtimeMinutesPerUnit) / 60 / selectedMachine.spec.capacityFactor;
      const totalDuration = setupHours + runtimeHours;

      const allocation = allocateWorkingSegments(
        order,
        selectedMachine.spec.id,
        selectedMachine.workingSegments,
        currentHour,
        totalDuration
      );
      const slackHours = order.dueHour - allocation.endHour;
      const criticalRatio = (order.dueHour - currentHour) / Math.max(0.05, totalDuration);

      return {
        order,
        effectiveSetupMinutes,
        setupHours,
        runtimeHours,
        totalDuration,
        allocation,
        slackHours,
        criticalRatio,
      };
    });

    const chosen = sortCandidatesByHeuristic(evaluatedCandidates, scenario.heuristic)[0];
    const { order, allocation, effectiveSetupMinutes, setupHours, runtimeHours } = chosen;

    let materialWaitHours = 0;
    for (const [matId, qty] of getOrderMaterialNeeds(order).entries()) {
      const mat = materialLedger.get(matId);
      if (mat && qty > mat.remainingBeforeRestock + EPS && allocation.startHour >= mat.effectiveRestockEtaHour - EPS) {
        materialWaitHours = Math.max(materialWaitHours, round2(mat.effectiveRestockEtaHour));
        mat.delayedOrderCodes.add(order.orderCode);
      }
    }
    reserveOrderMaterials(order, allocation.startHour, materialLedger);

    const slackHours = round2(order.dueHour - allocation.endHour);
    const latenessHours = Math.max(0, round2(allocation.endHour - order.dueHour));
    const isLate = latenessHours > 0.01;

    const conflicts: ConflictType[] = [];
    if (isLate) conflicts.push('DUE_DATE_SLIP');
    if (allocation.overtimeHoursUsed > EPS) conflicts.push('OVERTIME_REQUIRED');
    if (allocation.exceededHorizon) conflicts.push('SHIFT_CAPACITY_EXCEEDED');
    if (materialWaitHours > EPS) conflicts.push('MATERIAL_RESTOCK_WAIT');
    if (allocation.downtimeInterruptionHours > EPS) conflicts.push('DOWNTIME_DELAY');

    let status: OrderStatus = 'ON_TIME';
    if (allocation.exceededHorizon) {
      status = 'CAPACITY_OVERFLOW';
    } else if (isLate) {
      status = 'LATE';
    }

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
        ? `${selectedMachine.spec.name} (${allocation.startHour}h–${allocation.endHour}h): ${reasons.join('; ')}.`
        : `${selectedMachine.spec.name} (${allocation.startHour}h–${allocation.endHour}h) finished with ${slackHours}h slack.`;

    scheduledResults.push({
      order,
      assignedMachineId: selectedMachine.spec.id,
      assignedMachineName: selectedMachine.spec.name,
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
    });

    allTimelineSegments.push(...allocation.segments);

    const busyAdded = round2(allocation.regularHoursUsed + allocation.overtimeHoursUsed);
    selectedMachine.busyHours = round2(selectedMachine.busyHours + busyAdded);
    selectedMachine.regularHoursUsed = round2(selectedMachine.regularHoursUsed + allocation.regularHoursUsed);
    selectedMachine.overtimeHoursUsed = round2(selectedMachine.overtimeHoursUsed + allocation.overtimeHoursUsed);
    selectedMachine.queuePressureHours = round2(
      selectedMachine.queuePressureHours +
        Math.max(0, allocation.startHour - selectedMachine.spec.initialAvailableHour) +
        latenessHours
    );
    selectedMachine.assignedOrderCount += 1;
    if (isLate) selectedMachine.lateOrderCount += 1;
    selectedMachine.lastProductName = order.productName;
    selectedMachine.lastProductFamily = order.productFamily;
    selectedMachine.nextAvailableHour =
      findNextWorkingHour(selectedMachine.workingSegments, allocation.endHour) ?? allocation.endHour;

    unscheduled.delete(order.id);
  }

  const day1ShiftIndices = new Set(
    dataset.shifts.filter((s) => s.windowStartHour < 24).map((s) => s.shiftIndex)
  );

  const machineMetricsRaw: MachineUtilizationMetric[] = Array.from(machineStates.values()).map((mState) => {
    const calendarHours = mState.workingSegments.reduce((acc, s) => acc + (s.endHour - s.startHour), 0);
    const utilizationPct = calendarHours > EPS ? round2(Math.min(100, (mState.busyHours / calendarHours) * 100)) : 0;

    let day1PeakLoadPct = 0;
    for (const shiftIdx of day1ShiftIndices) {
      const shiftCal = mState.workingSegments
        .filter((s) => s.shiftIndex === shiftIdx)
        .reduce((acc, s) => acc + (s.endHour - s.startHour), 0);
      if (shiftCal <= EPS) continue;
      const shiftBusy = allTimelineSegments
        .filter((seg) => seg.machineId === mState.spec.id && seg.shiftIndex === shiftIdx)
        .reduce((acc, seg) => acc + (seg.endHour - seg.startHour), 0);
      const shiftPct = round2(Math.min(100, (shiftBusy / shiftCal) * 100));
      if (shiftPct > day1PeakLoadPct) {
        day1PeakLoadPct = shiftPct;
      }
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
  let highestMachineScore = -1;
  for (const metric of machineMetricsRaw) {
    const score = metric.utilizationPct + metric.lateOrderCount * 25 + metric.overtimeHoursUsed * 5;
    if (metric.assignedOrderCount > 0 && score > highestMachineScore) {
      highestMachineScore = score;
      bottleneckMachineId = metric.machineId;
    }
  }
  const machineMetrics = machineMetricsRaw.map((m) => ({
    ...m,
    isBottleneck: m.machineId === bottleneckMachineId,
  }));

  const materialSummariesRaw: MaterialLedgerSummary[] = Array.from(materialLedger.values()).map((mat) => {
    const remaining = round2(mat.totalRemaining);
    return {
      materialId: mat.spec.id,
      name: mat.spec.name,
      unit: mat.spec.unit,
      initialAvailableQty: mat.initialAvailableQty,
      restockQty: mat.restockQty,
      effectiveRestockEtaHour: mat.effectiveRestockEtaHour,
      totalRequiredQty: mat.totalRequiredQty,
      totalConsumedQty: mat.totalConsumedQty,
      remainingQtyAfterHorizon: remaining,
      reorderThreshold: mat.spec.reorderThreshold,
      belowReorderThreshold: remaining <= mat.spec.reorderThreshold,
      shortageQty: mat.shortageQty,
      delayedOrderCodes: Array.from(mat.delayedOrderCodes),
      isBottleneck: false,
    };
  });

  let bottleneckMaterialId: string | null = null;
  let highestMaterialPressure = 0;
  for (const mat of materialSummariesRaw) {
    const pressure = mat.shortageQty * 100 + mat.delayedOrderCodes.length * 20 + (mat.belowReorderThreshold ? 5 : 0);
    if (pressure > highestMaterialPressure) {
      highestMaterialPressure = pressure;
      bottleneckMaterialId = mat.materialId;
    }
  }
  const materialSummaries = materialSummariesRaw.map((m) => ({
    ...m,
    isBottleneck: m.materialId === bottleneckMaterialId,
  }));

  const suggestions = includeSuggestions
    ? generateResolutionSuggestions(scheduledResults, machineMetrics, materialSummaries, dataset, scenario)
    : [];

  const totalOrders = scheduledResults.length;
  const onTimeOrders = scheduledResults.filter((r) => r.status === 'ON_TIME').length;
  const lateOrders = scheduledResults.filter((r) => r.status === 'LATE').length;
  const blockedOrders = scheduledResults.filter(
    (r) => r.status === 'BLOCKED_MATERIAL' || r.status === 'CAPACITY_OVERFLOW'
  ).length;
  const scheduledCount = totalOrders - blockedOrders;
  const makespanHours = scheduledResults.reduce((max, r) => Math.max(max, r.endHour ?? 0), 0);
  const totalSetupHours = round2(scheduledResults.reduce((acc, r) => acc + r.setupHours, 0));
  const totalOvertimeHours = round2(scheduledResults.reduce((acc, r) => acc + r.overtimeHoursUsed, 0));
  const totalLatenessHours = round2(scheduledResults.reduce((acc, r) => acc + r.latenessHours, 0));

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
      scheduledOrders: scheduledCount,
      onTimeOrders,
      lateOrders,
      blockedOrders,
      onTimeRatePct: totalOrders > 0 ? round2((onTimeOrders / totalOrders) * 100) : 0,
      makespanHours: round2(makespanHours),
      totalSetupHours,
      totalOvertimeHours,
      totalLatenessHours,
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

  return executeScheduleCore(datasetValidation.sanitized, scenarioValidation.sanitized, validationIssues, true);
}

function generateResolutionSuggestions(
  scheduledOrders: ScheduledOrderResult[],
  machineMetrics: MachineUtilizationMetric[],
  materialSummaries: MaterialLedgerSummary[],
  dataset: PlantDataset,
  scenario: SimulationScenario
): ResolutionSuggestion[] {
  const suggestions: ResolutionSuggestion[] = [];

  for (const item of scheduledOrders) {
    if (item.status === 'LATE' && item.order.batchSize > 1) {
      const splitBatches = Math.ceil(item.order.batchSize / 2);
      const savedEstimate = round2(item.runtimeHours * (splitBatches / item.order.batchSize));
      suggestions.push({
        id: `SUG-SPLIT-${item.order.id}`,
        actionType: 'SPLIT_BATCH',
        severity: item.latenessHours > 3 ? 'high' : 'medium',
        title: `Split ${item.order.orderCode} (${item.order.batchSize} batches -> ${splitBatches} + ${item.order.batchSize - splitBatches})`,
        description: `Release ${splitBatches} priority batches before ${item.order.dueHour}h and defer the remaining ${item.order.batchSize - splitBatches} batches to recover ~${savedEstimate}h.`,
        targetOrderId: item.order.id,
        targetMachineId: item.assignedMachineId ?? undefined,
        estimatedHoursSaved: savedEstimate,
      });
    }

    if (item.status === 'BLOCKED_MATERIAL' && item.shortfallQty > 0) {
      suggestions.push({
        id: `SUG-MAT-SPLIT-${item.order.id}`,
        actionType: 'SPLIT_BATCH',
        severity: 'high',
        title: `Split or partial-release ${item.order.orderCode}`,
        description: `${item.order.orderCode} is blocked by a ${item.shortfallQty}-unit material deficit. Split batch size or expedite incoming restock.`,
        targetOrderId: item.order.id,
        estimatedHoursSaved: round2(item.runtimeHours),
      });
    }
  }

  for (const item of scheduledOrders) {
    if (item.status !== 'LATE' || !item.assignedMachineId) continue;
    const alternatives = machineMetrics.filter(
      (m) =>
        m.machineId !== item.assignedMachineId &&
        isMachineCompatible(item.order, m.machineId) &&
        m.utilizationPct < 80
    );
    if (alternatives.length > 0) {
      const bestAlt = [...alternatives].sort((a, b) => a.utilizationPct - b.utilizationPct)[0];
      suggestions.push({
        id: `SUG-REROUTE-${item.order.id}`,
        actionType: 'REROUTE_MACHINE',
        severity: 'medium',
        title: `Rebalance ${item.order.orderCode} to ${bestAlt.machineName}`,
        description: `${bestAlt.machineName} is at ${bestAlt.utilizationPct}% load vs. congestion on ${item.assignedMachineName}.`,
        targetOrderId: item.order.id,
        targetMachineId: bestAlt.machineId,
        estimatedHoursSaved: round2(Math.min(item.latenessHours, 2.5)),
      });
    }
  }

  const shiftPausedLate = scheduledOrders.filter(
    (r) => r.status === 'LATE' && r.downtimeInterruptionHours > 0.5
  );
  if (shiftPausedLate.length > 0) {
    const first = shiftPausedLate[0];
    suggestions.push({
      id: `SUG-OT-${first.order.id}`,
      actionType: 'ALLOW_OVERTIME',
      severity: 'high',
      title: 'Authorize +1.5h shift overtime cap',
      description: `${shiftPausedLate.length} late order(s) paused across off-shift gaps (e.g., ${first.order.orderCode}). Extending overtime cap avoids multi-hour restart delays.`,
      targetOrderId: first.order.id,
      targetMachineId: first.assignedMachineId ?? undefined,
      estimatedHoursSaved: round2(first.downtimeInterruptionHours),
    });
  }

  for (const mat of materialSummaries) {
    if (mat.shortageQty > 0 || mat.delayedOrderCodes.length > 0) {
      suggestions.push({
        id: `SUG-EXPEDITE-${mat.materialId}`,
        actionType: 'EXPEDITE_MATERIAL',
        severity: mat.shortageQty > 0 ? 'high' : 'medium',
        title: `Expedite ${mat.name} (ETA ${mat.effectiveRestockEtaHour}h)`,
        description:
          mat.shortageQty > 0
            ? `Deficit of ${mat.shortageQty} ${mat.unit} blocks ${mat.delayedOrderCodes.join(', ')}. Expedite restock delivery.`
            : `Restock arrival at ${mat.effectiveRestockEtaHour}h delayed ${mat.delayedOrderCodes.join(', ')}.`,
        targetMaterialId: mat.materialId,
        estimatedHoursSaved: round2(Math.max(1, mat.effectiveRestockEtaHour * 0.25)),
      });
    }
  }

  if (scheduledOrders.some((r) => r.status === 'LATE')) {
    const candidateHeuristics = (['EDD', 'CR_SLACK', 'SETUP_MIN'] as const).filter((h) => h !== scenario.heuristic);
    let bestAltHeuristic: { heuristic: SchedulingHeuristic; latenessSaved: number } | null = null;
    const currentLateness = scheduledOrders.reduce((acc, r) => acc + r.latenessHours, 0);

    for (const h of candidateHeuristics) {
      const altResult = executeScheduleCore(dataset, { ...scenario, heuristic: h }, [], false);
      const delta = round2(currentLateness - altResult.summary.totalLatenessHours);
      if (delta > 0.25 && (!bestAltHeuristic || delta > bestAltHeuristic.latenessSaved)) {
        bestAltHeuristic = { heuristic: h, latenessSaved: delta };
      }
    }

    if (bestAltHeuristic) {
      suggestions.push({
        id: `SUG-SEQ-${bestAltHeuristic.heuristic}`,
        actionType: 'ADJUST_SEQUENCE',
        severity: 'medium',
        title: `Switch dispatching rule to ${bestAltHeuristic.heuristic}`,
        description: `Switching to ${bestAltHeuristic.heuristic} reduces total due-date lateness by ${bestAltHeuristic.latenessSaved}h under current plant constraints.`,
        suggestedHeuristic: bestAltHeuristic.heuristic,
        estimatedHoursSaved: bestAltHeuristic.latenessSaved,
      });
    }
  }

  return suggestions.slice(0, 8);
}
