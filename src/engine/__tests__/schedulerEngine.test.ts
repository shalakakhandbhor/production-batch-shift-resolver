import { describe, expect, it } from 'vitest';
import { DEFAULT_PLANT_DATASET, DEFAULT_SIMULATION_SCENARIO } from '../../data/sampleDataset';
import type { PlantDataset, SimulationScenario } from '../../types/production';
import { runProductionSchedule } from '../schedulerEngine';

describe('schedulerEngine', () => {
  it('produces identical deterministic results across repeated runs', () => {
    const runA = runProductionSchedule(DEFAULT_PLANT_DATASET, DEFAULT_SIMULATION_SCENARIO);
    const runB = runProductionSchedule(DEFAULT_PLANT_DATASET, DEFAULT_SIMULATION_SCENARIO);
    expect(runA).toEqual(runB);
    expect(runA.summary.totalOrders).toBe(8);
    expect(runA.bottleneckMachineId).not.toBeNull();
    const cnc1 = runA.machineMetrics.find((m) => m.machineId === 'M-CNC-01');
    expect(cnc1?.day1PeakLoadPct).toBe(78);
  });

  it('reduces total changeover setup hours under SETUP_MIN vs EDD and CR_SLACK', () => {
    const edd = runProductionSchedule(DEFAULT_PLANT_DATASET, {
      ...DEFAULT_SIMULATION_SCENARIO,
      heuristic: 'EDD',
    });
    const setupMin = runProductionSchedule(DEFAULT_PLANT_DATASET, {
      ...DEFAULT_SIMULATION_SCENARIO,
      heuristic: 'SETUP_MIN',
    });
    const crSlack = runProductionSchedule(DEFAULT_PLANT_DATASET, {
      ...DEFAULT_SIMULATION_SCENARIO,
      heuristic: 'CR_SLACK',
    });

    expect(setupMin.summary.totalSetupHours).toBeLessThan(edd.summary.totalSetupHours);
    expect(crSlack.summary.scheduledOrders).toBe(8);
  });

  it('eliminates or halves changeover for matching product/family while protecting urgent deadlines', () => {
    const syntheticPlant: PlantDataset = {
      plantName: 'Test Cell',
      shifts: [{ shiftIndex: 1, name: 'Shift 1', windowStartHour: 0, regularHours: 12, maxOvertimeHours: 2 }],
      machines: [
        {
          id: 'M-1',
          name: 'Single Line',
          capacityFactor: 1.0,
          shiftHours: 12,
          maxOvertimeHours: 2,
          initialAvailableHour: 0,
        },
      ],
      materials: [],
      orders: [
        {
          id: 'O1',
          orderCode: 'O-1',
          productName: 'Valve A',
          productFamily: 'Valves',
          batchSize: 1,
          unitsPerBatch: 60,
          setupMinutes: 60,
          runtimeMinutesPerUnit: 1.0,
          dueHour: 2.5,
          priority: 5,
          materialRequirements: [],
        },
        {
          id: 'O2',
          orderCode: 'O-2',
          productName: 'Pump Z',
          productFamily: 'Pumps',
          batchSize: 1,
          unitsPerBatch: 60,
          setupMinutes: 60,
          runtimeMinutesPerUnit: 1.0,
          dueHour: 5.2,
          priority: 5,
          materialRequirements: [],
        },
        {
          id: 'O3',
          orderCode: 'O-3',
          productName: 'Valve A',
          productFamily: 'Valves',
          batchSize: 1,
          unitsPerBatch: 60,
          setupMinutes: 60,
          runtimeMinutesPerUnit: 1.0,
          dueHour: 11.0,
          priority: 2,
          materialRequirements: [],
        },
        {
          id: 'O4',
          orderCode: 'O-4',
          productName: 'Valve B',
          productFamily: 'Valves',
          batchSize: 1,
          unitsPerBatch: 60,
          setupMinutes: 60,
          runtimeMinutesPerUnit: 1.0,
          dueHour: 14.0,
          priority: 1,
          materialRequirements: [],
        },
      ],
    };

    const res = runProductionSchedule(syntheticPlant, {
      ...DEFAULT_SIMULATION_SCENARIO,
      heuristic: 'SETUP_MIN',
    });

    // O-1 finishes at 2h; O-2 has tight urgent slack (<= 4.5h with P5), so urgency safeguard dispatches O-2 before O-3, then O-3 -> O-4 halves family setup to 30m
    expect(res.scheduledOrders.map((r) => r.order.orderCode)).toEqual(['O-1', 'O-2', 'O-3', 'O-4']);
    expect(res.scheduledOrders[3].effectiveSetupMinutes).toBe(30);

    // When O-2 is NOT urgent (dueHour 12h, P2), SETUP_MIN groups O-3 (0m setup) and O-4 (30m family setup) right after O-1
    const relaxedPlant: PlantDataset = {
      ...syntheticPlant,
      orders: syntheticPlant.orders.map((o) => (o.id === 'O2' ? { ...o, dueHour: 12, priority: 2 } : o)),
    };
    const groupedRes = runProductionSchedule(relaxedPlant, {
      ...DEFAULT_SIMULATION_SCENARIO,
      heuristic: 'SETUP_MIN',
    });
    expect(groupedRes.scheduledOrders.map((r) => r.order.orderCode)).toEqual(['O-1', 'O-3', 'O-4', 'O-2']);
    expect(groupedRes.scheduledOrders[1].effectiveSetupMinutes).toBe(0);
    expect(groupedRes.scheduledOrders[2].effectiveSetupMinutes).toBe(30);
  });

  it('handles overlapping machine downtime windows and pauses/resumes jobs around downtime', () => {
    const withDowntime = runProductionSchedule(DEFAULT_PLANT_DATASET, {
      ...DEFAULT_SIMULATION_SCENARIO,
      machineDowntimes: [
        { id: 'DT-1', machineId: 'M-CNC-01', startHour: 2, endHour: 5, reason: 'Inspection' },
        { id: 'DT-2', machineId: 'M-CNC-01', startHour: 4, endHour: 8, reason: 'Calibration' },
      ],
    });

    const cnc1Segments = withDowntime.timelineSegments.filter((s) => s.machineId === 'M-CNC-01');
    for (const seg of cnc1Segments) {
      const overlapsMergedDowntime = seg.startHour < 8 - 1e-6 && seg.endHour > 2 + 1e-6;
      expect(overlapsMergedDowntime).toBe(false);
    }

    const cnc1Metric = withDowntime.machineMetrics.find((m) => m.machineId === 'M-CNC-01');
    // Merged downtime across [2, 8] inside Shift 1 [0, 8] equals 6h (no double counting of [4, 5])
    expect(cnc1Metric?.downtimeHours).toBe(6);
    expect(
      withDowntime.scheduledOrders.some((o) => o.conflicts.includes('DOWNTIME_DELAY'))
    ).toBe(true);
  });

  it('distinguishes material restock waits from permanent shortages', () => {
    const restockWaitPlant: PlantDataset = {
      plantName: 'Material Test',
      shifts: [{ shiftIndex: 1, name: 'Shift 1', windowStartHour: 0, regularHours: 16, maxOvertimeHours: 2 }],
      machines: [
        {
          id: 'M-1',
          name: 'Cell 1',
          capacityFactor: 1.0,
          shiftHours: 16,
          maxOvertimeHours: 2,
          initialAvailableHour: 0,
        },
      ],
      materials: [
        {
          id: 'MAT-1',
          name: 'Alloy Rod',
          unit: 'kg',
          availableQty: 20,
          reorderThreshold: 10,
          restockQty: 100,
          restockEtaHour: 6,
        },
      ],
      orders: [
        {
          id: 'W1',
          orderCode: 'WAIT-1',
          productName: 'Rod Part',
          productFamily: 'Rods',
          batchSize: 1,
          unitsPerBatch: 50,
          setupMinutes: 0,
          runtimeMinutesPerUnit: 1.2,
          dueHour: 10,
          priority: 4,
          materialRequirements: [{ materialId: 'MAT-1', qtyPerUnit: 1 }],
        },
      ],
    };

    const waitRes = runProductionSchedule(restockWaitPlant, DEFAULT_SIMULATION_SCENARIO);
    expect(waitRes.scheduledOrders[0].status).toBe('ON_TIME');
    expect(waitRes.scheduledOrders[0].startHour).toBe(6);
    expect(waitRes.scheduledOrders[0].materialWaitHours).toBe(6);
    expect(waitRes.scheduledOrders[0].conflicts).toContain('MATERIAL_RESTOCK_WAIT');

    const shortageScenario: SimulationScenario = {
      ...DEFAULT_SIMULATION_SCENARIO,
      materialAdjustments: [{ materialId: 'MAT-PEEK-RESIN', delayHours: 6, availableQtyMultiplier: 0 }],
    };
    const blockedRes = runProductionSchedule(DEFAULT_PLANT_DATASET, shortageScenario);
    const blocked = blockedRes.scheduledOrders.filter((o) => o.status === 'BLOCKED_MATERIAL');
    expect(blocked.length).toBeGreaterThan(0);
    expect(blockedRes.suggestions.some((s) => s.actionType === 'EXPEDITE_MATERIAL')).toBe(true);
  });

  it('handles rush order injection, empty order sets, and zero-machine datasets gracefully', () => {
    const emptyRes = runProductionSchedule(
      { ...DEFAULT_PLANT_DATASET, orders: [] },
      DEFAULT_SIMULATION_SCENARIO
    );
    expect(emptyRes.summary.onTimeRatePct).toBe(0);
    expect(emptyRes.summary.makespanHours).toBe(0);

    const noMachineRes = runProductionSchedule(
      { ...DEFAULT_PLANT_DATASET, machines: [] },
      DEFAULT_SIMULATION_SCENARIO
    );
    expect(noMachineRes.scheduledOrders.every((o) => o.status === 'CAPACITY_OVERFLOW')).toBe(true);

    const rushRes = runProductionSchedule(DEFAULT_PLANT_DATASET, {
      ...DEFAULT_SIMULATION_SCENARIO,
      injectedUrgentOrders: [
        {
          id: 'RUSH-1',
          orderCode: 'RUSH-901',
          productName: 'Valve Housing V4',
          productFamily: 'Valve-Series',
          batchSize: 2,
          unitsPerBatch: 30,
          setupMinutes: 45,
          runtimeMinutesPerUnit: 2.2,
          dueHour: 5.5,
          priority: 5,
          materialRequirements: [{ materialId: 'MAT-ALU-6061', qtyPerUnit: 2.0 }],
          compatibleMachineIds: ['M-CNC-01', 'M-CNC-02'],
        },
      ],
    });
    expect(rushRes.summary.totalOrders).toBe(9);
  });
});
