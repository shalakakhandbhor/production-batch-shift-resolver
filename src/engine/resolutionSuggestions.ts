import type {
  MachineUtilizationMetric,
  MaterialLedgerSummary,
  PlantDataset,
  ProductionOrder,
  ResolutionSuggestion,
  ScheduledOrderResult,
  SchedulingHeuristic,
  SimulationScenario,
} from '../types/production';
import { round2 } from './calendar';

function isMachineCompatible(order: ProductionOrder, machineId: string): boolean {
  if (!order.compatibleMachineIds || order.compatibleMachineIds.length === 0) return true;
  return order.compatibleMachineIds.includes(machineId);
}

function suggestBatchSplits(scheduledOrders: ScheduledOrderResult[]): ResolutionSuggestion[] {
  const results: ResolutionSuggestion[] = [];
  for (const item of scheduledOrders) {
    if (item.status === 'LATE' && item.order.batchSize > 1) {
      const splitBatches = Math.ceil(item.order.batchSize / 2);
      const savedEstimate = round2(item.runtimeHours * (splitBatches / item.order.batchSize));
      results.push({
        id: `SUG-SPLIT-${item.order.id}`,
        actionType: 'SPLIT_BATCH',
        severity: item.latenessHours > 3 ? 'high' : 'medium',
        title: `Split ${item.order.orderCode} (${item.order.batchSize} batches -> ${splitBatches} + ${item.order.batchSize - splitBatches})`,
        description: `Release ${splitBatches} priority batches before ${item.order.dueHour}h and defer the remaining ${item.order.batchSize - splitBatches} batches to recover ~${savedEstimate}h.`,
        targetOrderId: item.order.id,
        targetMachineId: item.assignedMachineId ?? undefined,
        estimatedHoursSaved: savedEstimate,
      });
    } else if (item.status === 'BLOCKED_MATERIAL' && item.shortfallQty > 0) {
      results.push({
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
  return results;
}

function suggestMachineRebalances(
  scheduledOrders: ScheduledOrderResult[],
  machineMetrics: MachineUtilizationMetric[]
): ResolutionSuggestion[] {
  const results: ResolutionSuggestion[] = [];
  for (const item of scheduledOrders) {
    if (item.status !== 'LATE' || !item.assignedMachineId) continue;
    const alternatives = machineMetrics.filter(
      (m) =>
        m.machineId !== item.assignedMachineId &&
        isMachineCompatible(item.order, m.machineId) &&
        m.utilizationPct < 80
    );
    if (alternatives.length === 0) continue;

    const bestAlt = [...alternatives].sort((a, b) => a.utilizationPct - b.utilizationPct)[0];
    results.push({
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
  return results;
}

function suggestOvertimeExpansion(scheduledOrders: ScheduledOrderResult[]): ResolutionSuggestion[] {
  const shiftPausedLate = scheduledOrders.filter(
    (r) => r.status === 'LATE' && r.downtimeInterruptionHours > 0.5
  );
  if (shiftPausedLate.length === 0) return [];

  const first = shiftPausedLate[0];
  return [
    {
      id: `SUG-OT-${first.order.id}`,
      actionType: 'ALLOW_OVERTIME',
      severity: 'high',
      title: 'Authorize +1.5h shift overtime cap',
      description: `${shiftPausedLate.length} late order(s) paused across off-shift gaps (e.g., ${first.order.orderCode}). Extending overtime cap avoids multi-hour restart delays.`,
      targetOrderId: first.order.id,
      targetMachineId: first.assignedMachineId ?? undefined,
      estimatedHoursSaved: round2(first.downtimeInterruptionHours),
    },
  ];
}

function suggestMaterialExpedites(materialSummaries: MaterialLedgerSummary[]): ResolutionSuggestion[] {
  const results: ResolutionSuggestion[] = [];
  for (const mat of materialSummaries) {
    if (mat.shortageQty <= 0 && mat.delayedOrderCodes.length === 0) continue;
    results.push({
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
  return results;
}

function suggestHeuristicSwitch(
  scheduledOrders: ScheduledOrderResult[],
  dataset: PlantDataset,
  scenario: SimulationScenario,
  evaluateAlternativeLateness: (ds: PlantDataset, sc: SimulationScenario) => number
): ResolutionSuggestion[] {
  if (!scheduledOrders.some((r) => r.status === 'LATE')) return [];

  const candidateHeuristics = (['EDD', 'CR_SLACK', 'SETUP_MIN'] as const).filter(
    (h) => h !== scenario.heuristic
  );
  const currentLateness = scheduledOrders.reduce((acc, r) => acc + r.latenessHours, 0);
  let bestAlt: { heuristic: SchedulingHeuristic; latenessSaved: number } | null = null;

  for (const h of candidateHeuristics) {
    const altLateness = evaluateAlternativeLateness(dataset, { ...scenario, heuristic: h });
    const delta = round2(currentLateness - altLateness);
    if (delta > 0.25 && (!bestAlt || delta > bestAlt.latenessSaved)) {
      bestAlt = { heuristic: h, latenessSaved: delta };
    }
  }

  if (!bestAlt) return [];
  return [
    {
      id: `SUG-SEQ-${bestAlt.heuristic}`,
      actionType: 'ADJUST_SEQUENCE',
      severity: 'medium',
      title: `Switch dispatching rule to ${bestAlt.heuristic}`,
      description: `Switching to ${bestAlt.heuristic} reduces total due-date lateness by ${bestAlt.latenessSaved}h under current plant constraints.`,
      suggestedHeuristic: bestAlt.heuristic,
      estimatedHoursSaved: bestAlt.latenessSaved,
    },
  ];
}

export function generateResolutionSuggestions(
  scheduledOrders: ScheduledOrderResult[],
  machineMetrics: MachineUtilizationMetric[],
  materialSummaries: MaterialLedgerSummary[],
  dataset: PlantDataset,
  scenario: SimulationScenario,
  evaluateAlternativeLateness: (ds: PlantDataset, sc: SimulationScenario) => number
): ResolutionSuggestion[] {
  return [
    ...suggestBatchSplits(scheduledOrders),
    ...suggestMachineRebalances(scheduledOrders, machineMetrics),
    ...suggestOvertimeExpansion(scheduledOrders),
    ...suggestMaterialExpedites(materialSummaries),
    ...suggestHeuristicSwitch(scheduledOrders, dataset, scenario, evaluateAlternativeLateness),
  ].slice(0, 8);
}
