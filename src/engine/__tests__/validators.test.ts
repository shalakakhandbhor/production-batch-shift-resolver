import { describe, expect, it } from 'vitest';
import { DEFAULT_PLANT_DATASET, DEFAULT_SIMULATION_SCENARIO } from '../../data/sampleDataset';
import type { PlantDataset, ProductionOrder, SimulationScenario } from '../../types/production';
import {
  clampFiniteNumber,
  loadScenarioFromStorage,
  resetScenarioStorage,
  saveScenarioToStorage,
  validateOrder,
  validatePlantDataset,
  validateScenario,
} from '../validators';

describe('validators', () => {
  it('clamps out-of-range, negative, NaN, and Infinity numeric values safely', () => {
    const issues: Array<{ field: string; message: string; severity: 'error' | 'warning' }> = [];
    expect(clampFiniteNumber(-5, 1, 100, 10, 'batchSize', issues)).toBe(1);
    expect(clampFiniteNumber(Number.NaN, 1, 100, 10, 'units', issues)).toBe(10);
    expect(clampFiniteNumber(Number.POSITIVE_INFINITY, 1, 100, 10, 'runtime', issues)).toBe(10);
    expect(clampFiniteNumber(999, 1, 100, 10, 'cap', issues)).toBe(100);
    expect(issues.length).toBe(4);
  });

  it('sanitizes invalid order parameters without throwing', () => {
    const badOrder: ProductionOrder = {
      id: ' ',
      orderCode: ' ',
      productName: ' ',
      productFamily: '',
      batchSize: -10,
      unitsPerBatch: Number.NaN,
      setupMinutes: -30,
      runtimeMinutesPerUnit: 0,
      dueHour: -2,
      priority: 99 as 1,
      materialRequirements: [
        { materialId: 'NON_EXISTENT', qtyPerUnit: 5 },
        { materialId: 'MAT-ALU-6061', qtyPerUnit: -3 },
      ],
      compatibleMachineIds: ['UNKNOWN_MACHINE'],
    };

    const matIds = new Set(DEFAULT_PLANT_DATASET.materials.map((m) => m.id));
    const macIds = new Set(DEFAULT_PLANT_DATASET.machines.map((m) => m.id));
    const res = validateOrder(badOrder, matIds, macIds);

    expect(res.valid).toBe(false);
    expect(res.sanitized.batchSize).toBe(1);
    expect(res.sanitized.unitsPerBatch).toBe(1);
    expect(res.sanitized.setupMinutes).toBe(0);
    expect(res.sanitized.runtimeMinutesPerUnit).toBe(0.05);
    expect(res.sanitized.dueHour).toBe(0.5);
    expect(res.sanitized.priority).toBe(5);
    expect(res.sanitized.materialRequirements).toEqual([]);
    expect(res.sanitized.compatibleMachineIds).toBeUndefined();
  });

  it('repairs inverted downtime intervals and extreme material adjustments', () => {
    const badScenario: SimulationScenario = {
      heuristic: 'INVALID' as SimulationScenario['heuristic'],
      shiftHoursOverride: -3,
      maxOvertimeHoursOverride: Number.POSITIVE_INFINITY,
      machineDowntimes: [
        { id: 'd1', machineId: 'M-CNC-01', startHour: 10, endHour: 4, reason: '' },
        { id: 'd2', machineId: 'UNKNOWN', startHour: 1, endHour: 3, reason: 'ignored' },
      ],
      materialAdjustments: [
        { materialId: 'MAT-ALU-6061', delayHours: -999, availableQtyMultiplier: -2 },
      ],
      injectedUrgentOrders: [],
    };

    const res = validateScenario(badScenario, DEFAULT_PLANT_DATASET);
    expect(res.valid).toBe(false);
    expect(res.sanitized.heuristic).toBe('EDD');
    expect(res.sanitized.shiftHoursOverride).toBe(1);
    expect(res.sanitized.maxOvertimeHoursOverride).toBe(2);
    expect(res.sanitized.machineDowntimes).toHaveLength(1);
    expect(res.sanitized.machineDowntimes[0].endHour).toBeGreaterThan(
      res.sanitized.machineDowntimes[0].startHour
    );
    expect(res.sanitized.materialAdjustments[0].delayHours).toBe(-48);
    expect(res.sanitized.materialAdjustments[0].availableQtyMultiplier).toBe(0);
  });

  it('handles malformed dataset shapes, duplicate IDs, and restores default shifts when empty', () => {
    const malformed = {
      plantName: '',
      orders: [DEFAULT_PLANT_DATASET.orders[0], DEFAULT_PLANT_DATASET.orders[0]],
      machines: [DEFAULT_PLANT_DATASET.machines[0], DEFAULT_PLANT_DATASET.machines[0]],
      materials: DEFAULT_PLANT_DATASET.materials,
      shifts: [],
    } as PlantDataset;
    const res = validatePlantDataset(malformed);
    expect(res.sanitized.plantName).toBe('Production Plant');
    expect(res.sanitized.orders).toHaveLength(1);
    expect(res.sanitized.machines).toHaveLength(1);
    expect(res.sanitized.shifts.length).toBe(DEFAULT_PLANT_DATASET.shifts.length);
  });

  it('recovers cleanly from corrupted, quota-exceeded, or blocked localStorage', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: mockStorage },
      configurable: true,
    });

    store.set('prod_conflict_resolver_v1', '{not-valid-json');
    expect(loadScenarioFromStorage().dataset.orders).toHaveLength(DEFAULT_PLANT_DATASET.orders.length);

    store.set('prod_conflict_resolver_v1', JSON.stringify({ dataset: { orders: 'corrupt' }, scenario: {} }));
    expect(loadScenarioFromStorage().dataset.machines).toHaveLength(DEFAULT_PLANT_DATASET.machines.length);

    store.set(
      'prod_conflict_resolver_v1',
      '{"__proto__":{"polluted":true},"dataset":{"orders":[],"machines":[],"materials":[],"shifts":[]},"scenario":{}}'
    );
    expect(loadScenarioFromStorage().dataset.orders).toHaveLength(DEFAULT_PLANT_DATASET.orders.length);

    store.set('prod_conflict_resolver_v1', 'x'.repeat(300_000));
    expect(loadScenarioFromStorage().dataset.orders).toHaveLength(DEFAULT_PLANT_DATASET.orders.length);

    const saved = saveScenarioToStorage({
      dataset: DEFAULT_PLANT_DATASET,
      scenario: { ...DEFAULT_SIMULATION_SCENARIO, heuristic: 'SETUP_MIN' },
    });
    expect(saved).toBe(true);
    expect(loadScenarioFromStorage().scenario.heuristic).toBe('SETUP_MIN');

    const reset = resetScenarioStorage();
    expect(reset.scenario.heuristic).toBe('EDD');
    expect(store.has('prod_conflict_resolver_v1')).toBe(false);

    // Simulate quota exceeded / SecurityError when accessing localStorage
    Object.defineProperty(globalThis, 'window', {
      value: {
        get localStorage() {
          throw new Error('SecurityError: storage blocked');
        },
      },
      configurable: true,
    });
    expect(loadScenarioFromStorage().dataset.orders).toHaveLength(DEFAULT_PLANT_DATASET.orders.length);
    expect(saveScenarioToStorage({ dataset: DEFAULT_PLANT_DATASET, scenario: DEFAULT_SIMULATION_SCENARIO })).toBe(false);
    expect(resetScenarioStorage().scenario.heuristic).toBe('EDD');
  });
});
