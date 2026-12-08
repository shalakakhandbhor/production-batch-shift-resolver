import { describe, expect, it } from 'vitest';
import { DEFAULT_PLANT_DATASET, DEFAULT_SIMULATION_SCENARIO } from '../../data/sampleDataset';
import { runProductionSchedule } from '../../engine/schedulerEngine';
import { buildShiftHandoverBrief } from '../handoverBrief';

describe('buildShiftHandoverBrief', () => {
  it('generates a clean operational handover brief without complexity jargon', () => {
    const scenario = {
      ...DEFAULT_SIMULATION_SCENARIO,
      machineDowntimes: [
        { id: 'DT-1', machineId: 'M-CNC-01', startHour: 3, endHour: 6, reason: 'Belt inspection' },
      ],
    };
    const simulation = runProductionSchedule(DEFAULT_PLANT_DATASET, scenario);
    const brief = buildShiftHandoverBrief(DEFAULT_PLANT_DATASET, scenario, simulation);

    expect(brief).toContain('Shift Handover Brief');
    expect(brief).toContain('On-Time Delivery:');
    expect(brief).toContain('Primary Bottleneck Line:');
    expect(brief).toContain('Downtime on CNC Mill Line 1: 3h–6h (Belt inspection)');
    expect(brief).not.toMatch(/O\(/);
  });
});
