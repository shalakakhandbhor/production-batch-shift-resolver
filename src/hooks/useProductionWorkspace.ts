import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_PLANT_DATASET, DEFAULT_SIMULATION_SCENARIO } from '../data/sampleDataset';
import { runProductionSchedule } from '../engine/schedulerEngine';
import {
  loadScenarioFromStorage,
  resetScenarioStorage,
  saveScenarioToStorage,
} from '../engine/validators';
import type {
  PlantDataset,
  ProductionOrder,
  ResolutionSuggestion,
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

export function useProductionWorkspace() {
  const [initialState] = useState(() => loadScenarioFromStorage());
  const [dataset, setDataset] = useState<PlantDataset>(initialState.dataset);
  const [scenario, setScenario] = useState<SimulationScenario>(initialState.scenario);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  useEffect(() => {
    saveScenarioToStorage({ dataset, scenario });
  }, [dataset, scenario]);

  const simulation = useMemo(() => runProductionSchedule(dataset, scenario), [dataset, scenario]);
  const baselineSimulation = useMemo(
    () => runProductionSchedule(DEFAULT_PLANT_DATASET, DEFAULT_SIMULATION_SCENARIO),
    []
  );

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

  const handleHeuristicChange = (heuristic: SchedulingHeuristic) => {
    setScenario((prev) => ({ ...prev, heuristic }));
  };

  const handleResetDefaults = () => {
    const clean = resetScenarioStorage();
    setDataset(clean.dataset);
    setScenario(clean.scenario);
    setSelectedOrderId(null);
    setActionNotice('Restored default plant dataset and baseline parameters.');
  };

  const handleInjectRushPreset = () => {
    const rushIndex = scenario.injectedUrgentOrders.length + 1;
    const rushOrder: ProductionOrder = {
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
    setScenario((prev) => ({
      ...prev,
      injectedUrgentOrders: [...prev.injectedUrgentOrders, rushOrder],
    }));
    setActionNotice(`Injected Priority-5 rush order ${rushOrder.orderCode}.`);
  };

  const handleSaveOrder = (savedOrder: ProductionOrder, asUrgentInjection: boolean) => {
    if (editingOrderId) {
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
      setActionNotice(`Updated order ${savedOrder.orderCode}.`);
    } else if (asUrgentInjection) {
      setScenario((prev) => ({
        ...prev,
        injectedUrgentOrders: [...prev.injectedUrgentOrders, savedOrder],
      }));
      setActionNotice(`Injected rush order ${savedOrder.orderCode}.`);
    } else {
      setDataset((prev) => ({
        ...prev,
        orders: [...prev.orders, savedOrder],
      }));
      setActionNotice(`Added order ${savedOrder.orderCode} to plant schedule.`);
    }
    setModalOpen(false);
    setEditingOrderId(null);
  };

  const handleDeleteOrder = (orderId: string) => {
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
      setScenario((prev) => ({ ...prev, heuristic: suggestion.suggestedHeuristic! }));
      setActionNotice(`Applied fix: switched dispatching rule to ${suggestion.suggestedHeuristic}.`);
      return;
    }

    if (suggestion.actionType === 'ALLOW_OVERTIME') {
      const currentOt = scenario.maxOvertimeHoursOverride ?? 2;
      const nextOt = Math.min(12, currentOt + 1.5);
      setScenario((prev) => ({
        ...prev,
        maxOvertimeHoursOverride: nextOt,
      }));
      setActionNotice(`Applied fix: raised max shift overtime cap to ${nextOt}h.`);
      return;
    }

    if (suggestion.actionType === 'EXPEDITE_MATERIAL' && suggestion.targetMaterialId) {
      const matId = suggestion.targetMaterialId;
      setScenario((prev) => {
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
      });
      setActionNotice(`Applied fix: ${suggestion.title}.`);
      return;
    }

    if (suggestion.actionType === 'REROUTE_MACHINE' && suggestion.targetOrderId && suggestion.targetMachineId) {
      const targetId = suggestion.targetOrderId;
      const machineId = suggestion.targetMachineId;
      const updateList = (orders: ProductionOrder[]) =>
        orders.map((o) => (o.id === targetId ? { ...o, compatibleMachineIds: [machineId] } : o));

      if (injectedOrderIds.has(targetId)) {
        setScenario((prev) => ({
          ...prev,
          injectedUrgentOrders: updateList(prev.injectedUrgentOrders),
        }));
      } else {
        setDataset((prev) => ({ ...prev, orders: updateList(prev.orders) }));
      }
      setActionNotice(`Applied fix: ${suggestion.title}.`);
      return;
    }

    if (suggestion.actionType === 'SPLIT_BATCH' && suggestion.targetOrderId) {
      const targetId = suggestion.targetOrderId;
      const allIds = new Set([...dataset.orders, ...scenario.injectedUrgentOrders].map((o) => o.id));
      const splitInList = (orders: ProductionOrder[]): ProductionOrder[] => {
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
      };

      if (injectedOrderIds.has(targetId)) {
        setScenario((prev) => ({
          ...prev,
          injectedUrgentOrders: splitInList(prev.injectedUrgentOrders),
        }));
      } else {
        setDataset((prev) => ({ ...prev, orders: splitInList(prev.orders) }));
      }
      setActionNotice(`Applied fix: ${suggestion.title}.`);
    }
  };

  return {
    dataset,
    scenario,
    setScenario,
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
    handleHeuristicChange,
    handleResetDefaults,
    handleInjectRushPreset,
    handleSaveOrder,
    handleDeleteOrder,
    handleApplySuggestion,
  };
}
