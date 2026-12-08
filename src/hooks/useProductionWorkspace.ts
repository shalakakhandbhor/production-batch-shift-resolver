import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_PLANT_DATASET, DEFAULT_SIMULATION_SCENARIO } from '../data/sampleDataset';
import { runProductionSchedule } from '../engine/schedulerEngine';
import {
  loadScenarioFromStorage,
  resetScenarioStorage,
  saveScenarioToStorage,
} from '../engine/validators';
import { buildShiftHandoverBrief } from '../utils/handoverBrief';
import type {
  PlantDataset,
  ProductionOrder,
  ResolutionSuggestion,
  ScheduleSimulationResult,
  SchedulingHeuristic,
  SimulationScenario,
} from '../types/production';

function buildUniqueOrderId(baseId: string, existingIds: Set<string>): string {
  let candidate = `${baseId}-B`;
  let counter = 2;
  while (existingIds.has(candidate)) {
    candidate = `${baseId}-B${counter}`;
    counter += 1;
  }
  return candidate;
}

function buildRushOrder(rushIndex: number): ProductionOrder {
  return {
    id: `RUSH-${Date.now()}-${rushIndex}`,
    orderCode: `RUSH-90${rushIndex}`,
    productName: 'Valve Housing V4',
    productFamily: 'Valve-Series',
    batchSize: 2,
    unitsPerBatch: 30,
    setupMinutes: 45,
    runtimeMinutesPerUnit: 2.2,
    dueHour: 8.5,
    priority: 5,
    materialRequirements: [
      { materialId: 'MAT-ALU-6061', qtyPerUnit: 2.0 },
      { materialId: 'MAT-SEAL-VITON', qtyPerUnit: 1.0 },
    ],
    compatibleMachineIds: ['M-CNC-01', 'M-CNC-02'],
  };
}

function splitOrderInList(
  orders: ProductionOrder[],
  targetId: string,
  allIds: Set<string>
): ProductionOrder[] {
  const idx = orders.findIndex((o) => o.id === targetId);
  if (idx === -1) return orders;
  const orig = orders[idx];
  if (orig.batchSize <= 1) return orders;

  const firstBatches = Math.ceil(orig.batchSize / 2);
  const secondBatches = orig.batchSize - firstBatches;
  const partA: ProductionOrder = {
    ...orig,
    orderCode: `${orig.orderCode}-A`,
    batchSize: firstBatches,
  };
  const partB: ProductionOrder = {
    ...orig,
    id: buildUniqueOrderId(orig.id, allIds),
    orderCode: `${orig.orderCode}-B`,
    batchSize: secondBatches,
    priority: Math.max(1, orig.priority - 1) as 1 | 2 | 3 | 4 | 5,
    dueHour: orig.dueHour + 4,
  };
  return [...orders.slice(0, idx), partA, partB, ...orders.slice(idx + 1)];
}

function rerouteOrderInList(
  orders: ProductionOrder[],
  targetId: string,
  machineId: string
): ProductionOrder[] {
  return orders.map((o) => (o.id === targetId ? { ...o, compatibleMachineIds: [machineId] } : o));
}

function formatImpactDeltaSuffix(
  before: ScheduleSimulationResult,
  after: ScheduleSimulationResult
): string {
  const parts: string[] = [];
  const onTimeDiff = Math.round((after.summary.onTimeRatePct - before.summary.onTimeRatePct) * 10) / 10;
  const slipDiff = Math.round((after.summary.totalLatenessHours - before.summary.totalLatenessHours) * 100) / 100;
  const otDiff = Math.round((after.summary.totalOvertimeHours - before.summary.totalOvertimeHours) * 100) / 100;

  if (Math.abs(onTimeDiff) >= 0.1) {
    parts.push(`On-Time ${before.summary.onTimeRatePct}% -> ${after.summary.onTimeRatePct}%`);
  }
  if (Math.abs(slipDiff) >= 0.05) {
    parts.push(`Due-Date Slip ${before.summary.totalLatenessHours}h -> ${after.summary.totalLatenessHours}h`);
  }
  if (Math.abs(otDiff) >= 0.05) {
    parts.push(`Overtime ${before.summary.totalOvertimeHours}h -> ${after.summary.totalOvertimeHours}h`);
  }
  if (before.bottleneckMachineId !== after.bottleneckMachineId) {
    const afterName =
      after.machineMetrics.find((m) => m.machineId === after.bottleneckMachineId)?.machineName ?? 'None';
    parts.push(`Bottleneck -> ${afterName}`);
  }

  return parts.length > 0 ? ` (${parts.join(' · ')})` : '';
}

export function useProductionWorkspace() {
  const [initialState] = useState(() => loadScenarioFromStorage());
  const [dataset, setDataset] = useState<PlantDataset>(initialState.dataset);
  const [scenario, setScenario] = useState<SimulationScenario>(initialState.scenario);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [handoverPreviewText, setHandoverPreviewText] = useState<string | null>(null);

  useEffect(() => {
    saveScenarioToStorage({ dataset, scenario });
  }, [dataset, scenario]);

  const simulation = useMemo(() => runProductionSchedule(dataset, scenario), [dataset, scenario]);
  const baselineSimulation = useMemo(
    () => runProductionSchedule(DEFAULT_PLANT_DATASET, DEFAULT_SIMULATION_SCENARIO),
    []
  );

  const previousSimulationRef = useRef<ScheduleSimulationResult>(simulation);
  const pendingNoticePrefixRef = useRef<string | null>(null);

  useEffect(() => {
    if (pendingNoticePrefixRef.current) {
      const prefix = pendingNoticePrefixRef.current;
      pendingNoticePrefixRef.current = null;
      const suffix = formatImpactDeltaSuffix(previousSimulationRef.current, simulation);
      setActionNotice(`${prefix}${suffix}`);
    }
    previousSimulationRef.current = simulation;
  }, [simulation]);

  const hasCustomChanges = useMemo(
    () =>
      JSON.stringify(dataset) !== JSON.stringify(DEFAULT_PLANT_DATASET) ||
      JSON.stringify(scenario) !== JSON.stringify(DEFAULT_SIMULATION_SCENARIO),
    [dataset, scenario]
  );

  const injectedOrderIds = useMemo(
    () => new Set(scenario.injectedUrgentOrders.map((o) => o.id)),
    [scenario.injectedUrgentOrders]
  );

  const editingOrder: ProductionOrder | null = useMemo(() => {
    if (!editingOrderId) return null;
    return [...dataset.orders, ...scenario.injectedUrgentOrders].find((o) => o.id === editingOrderId) ?? null;
  }, [dataset.orders, editingOrderId, scenario.injectedUrgentOrders]);

  const updateScenarioWithImpact = (
    updater: (prev: SimulationScenario) => SimulationScenario,
    noticeLabel: string
  ) => {
    pendingNoticePrefixRef.current = noticeLabel;
    setScenario(updater);
  };

  const handleHeuristicChange = (heuristic: SchedulingHeuristic) => {
    if (heuristic === scenario.heuristic) return;
    updateScenarioWithImpact(
      (prev) => ({ ...prev, heuristic }),
      `Switched dispatching rule to ${heuristic}`
    );
  };

  const handleResetDefaults = () => {
    const clean = resetScenarioStorage();
    pendingNoticePrefixRef.current = null;
    setDataset(clean.dataset);
    setScenario(clean.scenario);
    setSelectedOrderId(null);
    setHandoverPreviewText(null);
    setActionNotice('Restored default plant dataset and baseline schedule.');
  };

  const handleInjectRushPreset = () => {
    const rushOrder = buildRushOrder(scenario.injectedUrgentOrders.length + 1);
    updateScenarioWithImpact(
      (prev) => ({
        ...prev,
        injectedUrgentOrders: [...prev.injectedUrgentOrders, rushOrder],
      }),
      `Injected Priority-5 rush order ${rushOrder.orderCode}`
    );
  };

  const handleSaveOrder = (savedOrder: ProductionOrder, asUrgentInjection: boolean) => {
    if (editingOrderId) {
      pendingNoticePrefixRef.current = `Updated order ${savedOrder.orderCode}`;
      if (injectedOrderIds.has(editingOrderId)) {
        setScenario((prev) => ({
          ...prev,
          injectedUrgentOrders: prev.injectedUrgentOrders.map((o) =>
            o.id === editingOrderId ? savedOrder : o
          ),
        }));
      } else {
        setDataset((prev) => ({
          ...prev,
          orders: prev.orders.map((o) => (o.id === editingOrderId ? savedOrder : o)),
        }));
      }
    } else if (asUrgentInjection) {
      updateScenarioWithImpact(
        (prev) => ({
          ...prev,
          injectedUrgentOrders: [...prev.injectedUrgentOrders, savedOrder],
        }),
        `Injected rush order ${savedOrder.orderCode}`
      );
    } else {
      pendingNoticePrefixRef.current = `Added order ${savedOrder.orderCode}`;
      setDataset((prev) => ({ ...prev, orders: [...prev.orders, savedOrder] }));
    }
    setModalOpen(false);
    setEditingOrderId(null);
  };

  const handleDeleteOrder = (orderId: string) => {
    pendingNoticePrefixRef.current = 'Removed order from schedule';
    if (injectedOrderIds.has(orderId)) {
      setScenario((prev) => ({
        ...prev,
        injectedUrgentOrders: prev.injectedUrgentOrders.filter((o) => o.id !== orderId),
      }));
    } else {
      setDataset((prev) => ({
        ...prev,
        orders: prev.orders.filter((o) => o.id !== orderId),
      }));
    }
    if (selectedOrderId === orderId) {
      setSelectedOrderId(null);
    }
  };

  const handleApplySuggestion = (suggestion: ResolutionSuggestion) => {
    if (suggestion.actionType === 'ADJUST_SEQUENCE' && suggestion.suggestedHeuristic) {
      updateScenarioWithImpact(
        (prev) => ({ ...prev, heuristic: suggestion.suggestedHeuristic! }),
        `Applied fix: switched dispatching rule to ${suggestion.suggestedHeuristic}`
      );
      return;
    }

    if (suggestion.actionType === 'ALLOW_OVERTIME') {
      const nextOt = Math.min(12, (scenario.maxOvertimeHoursOverride ?? 2) + 1.5);
      updateScenarioWithImpact(
        (prev) => ({ ...prev, maxOvertimeHoursOverride: nextOt }),
        `Applied fix: raised max shift overtime cap to ${nextOt}h`
      );
      return;
    }

    if (suggestion.actionType === 'EXPEDITE_MATERIAL' && suggestion.targetMaterialId) {
      const matId = suggestion.targetMaterialId;
      updateScenarioWithImpact(
        (prev) => {
          const existing = prev.materialAdjustments.find((a) => a.materialId === matId);
          const updated = existing
            ? { ...existing, delayHours: existing.delayHours - 4 }
            : { materialId: matId, delayHours: -4, availableQtyMultiplier: 1 };
          return {
            ...prev,
            materialAdjustments: [
              ...prev.materialAdjustments.filter((a) => a.materialId !== matId),
              updated,
            ],
          };
        },
        `Applied fix: ${suggestion.title}`
      );
      return;
    }

    if (suggestion.actionType === 'REROUTE_MACHINE' && suggestion.targetOrderId && suggestion.targetMachineId) {
      const targetId = suggestion.targetOrderId;
      const machineId = suggestion.targetMachineId;
      pendingNoticePrefixRef.current = `Applied fix: ${suggestion.title}`;
      if (injectedOrderIds.has(targetId)) {
        setScenario((prev) => ({
          ...prev,
          injectedUrgentOrders: rerouteOrderInList(prev.injectedUrgentOrders, targetId, machineId),
        }));
      } else {
        setDataset((prev) => ({ ...prev, orders: rerouteOrderInList(prev.orders, targetId, machineId) }));
      }
      return;
    }

    if (suggestion.actionType === 'SPLIT_BATCH' && suggestion.targetOrderId) {
      const targetId = suggestion.targetOrderId;
      const allIds = new Set([...dataset.orders, ...scenario.injectedUrgentOrders].map((o) => o.id));
      pendingNoticePrefixRef.current = `Applied fix: ${suggestion.title}`;
      if (injectedOrderIds.has(targetId)) {
        setScenario((prev) => ({
          ...prev,
          injectedUrgentOrders: splitOrderInList(prev.injectedUrgentOrders, targetId, allIds),
        }));
      } else {
        setDataset((prev) => ({ ...prev, orders: splitOrderInList(prev.orders, targetId, allIds) }));
      }
    }
  };

  const handleCopyHandoverBrief = async () => {
    const brief = buildShiftHandoverBrief(dataset, scenario, simulation);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(brief);
        setActionNotice('Shift handover summary copied to clipboard.');
        return;
      }
    } catch {
      // Fallback below opens a copyable brief panel when clipboard access is blocked
    }
    setHandoverPreviewText(brief);
    setActionNotice('Shift handover summary prepared below for copying.');
  };

  return {
    dataset,
    scenario,
    setScenario: (next: SimulationScenario, notice?: string) => {
      if (notice) {
        pendingNoticePrefixRef.current = notice;
      }
      setScenario(next);
    },
    simulation,
    baselineSimulation,
    hasCustomChanges,
    injectedOrderIds,
    selectedOrderId,
    setSelectedOrderId,
    modalOpen,
    setModalOpen,
    editingOrderId,
    setEditingOrderId,
    editingOrder,
    actionNotice,
    setActionNotice,
    handoverPreviewText,
    setHandoverPreviewText,
    handleHeuristicChange,
    handleResetDefaults,
    handleInjectRushPreset,
    handleSaveOrder,
    handleDeleteOrder,
    handleApplySuggestion,
    handleCopyHandoverBrief,
  };
}
