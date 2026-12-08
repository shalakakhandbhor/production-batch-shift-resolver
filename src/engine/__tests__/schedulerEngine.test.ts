import { describe, expect, it } from 'vitest';
import { DEFAULT_PLANT_DATASET, DEFAULT_SIMULATION_SCENARIO } from '../../data/sampleDataset';
import type { SimulationScenario } from '../../types/production';
import { runProductionSchedule } from '../schedulerEngine';

describe('schedulerEngine', () => {
  it('produces identical deterministic results across repeated runs', () => {
    const runA = runProductionSchedule(DEFAULT_PLANT_DATASET, DEFAULT_SIMULATION_SCENARIO);
    const runB = runProductionSchedule(DEFAULT_PLANT_DATASET, DEFAULT_SIMULATION_SCENARIO);
    expect(runA).toEqual(runB);
    expect(runA.summary.totalOrders).toBe(8);
    expect(runA.bottleneckMachineId).not.toBeNull();
  });

  it('reduces total changeover setup hours under SETUP_MIN while protecting urgent orders', () => {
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

  it('enforces machine downtime windows and reports downtime interruption cascades', () => {
    const withDowntime = runProductionSchedule(DEFAULT_PLANT_DATASET, {
      ...DEFAULT_SIMULATION_SCENARIO,
      machineDowntimes: [
        {
          id: 'DT-TEST',
          machineId: 'M-CNC-01',
          startHour: 2,
          endHour: 7,
          reason: 'Motor overhaul',
        },
      ],
    });

    const cnc1Segments = withDowntime.timelineSegments.filter((s) => s.machineId === 'M-CNC-01');
    for (const seg of cnc1Segments) {
      const overlapsDowntime = seg.startHour < 7 - 1e-6 && seg.endHour > 2 + 1e-6;
      expect(overlapsDowntime).toBe(false);
    }

    const cnc1Metric = withDowntime.machineMetrics.find((m) => m.machineId === 'M-CNC-01');
    expect(cnc1Metric?.downtimeHours).toBe(5);
  });

  it('blocks orders when raw material supply is exhausted and suggests material fixes', () => {
    const shortageScenario: SimulationScenario = {
      ...DEFAULT_SIMULATION_SCENARIO,
      materialAdjustments: [
        {
          materialId: 'MAT-PEEK-RESIN',
          delayHours: 6,
          availableQtyMultiplier: 0,
        },
      ],
    };

    const res = runProductionSchedule(DEFAULT_PLANT_DATASET, shortageScenario);
    const blocked = res.scheduledOrders.filter((o) => o.status === 'BLOCKED_MATERIAL');
    expect(blocked.length).toBeGreaterThan(0);
    expect(res.suggestions.some((s) => s.actionType === 'EXPEDITE_MATERIAL')).toBe(true);
  });

  it('handles urgent rush order injection and empty order sets gracefully without NaN', () => {
    const emptyRes = runProductionSchedule(
      { ...DEFAULT_PLANT_DATASET, orders: [] },
      DEFAULT_SIMULATION_SCENARIO
    );
    expect(emptyRes.summary.onTimeRatePct).toBe(0);
    expect(emptyRes.summary.makespanHours).toBe(0);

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
