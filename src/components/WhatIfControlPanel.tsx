import { Sliders, Zap } from 'lucide-react';
import type { Machine, RawMaterial, SimulationScenario } from '../types/production';
import { ShiftPolicyCard } from './whatif/ShiftPolicyCard';
import { DowntimeWindowCard } from './whatif/DowntimeWindowCard';
import { MaterialImpactCard } from './whatif/MaterialImpactCard';

interface WhatIfControlPanelProps {
  machines: Machine[];
  materials: RawMaterial[];
  scenario: SimulationScenario;
  onScenarioChange: (next: SimulationScenario, notice?: string) => void;
  onInjectRushPreset: () => void;
}

export function WhatIfControlPanel({
  machines,
  materials,
  scenario,
  onScenarioChange,
  onInjectRushPreset,
}: WhatIfControlPanelProps) {
  const handleSimulateLineBreakdownPreset = () => {
    const targetMachine = machines[0];
    if (!targetMachine) return;
    onScenarioChange(
      {
        ...scenario,
        machineDowntimes: [
          ...scenario.machineDowntimes,
          {
            id: `DT-PRESET-${Date.now()}`,
            machineId: targetMachine.id,
            startHour: 3,
            endHour: 7,
            reason: 'Motor thermal fault (simulated)',
          },
        ],
      },
      `Simulated ${targetMachine.name} breakdown (3h–7h)`
    );
  };

  const handleSimulateSupplierDelayPreset = () => {
    const targetMaterial = materials[0];
    if (!targetMaterial) return;
    const others = scenario.materialAdjustments.filter((a) => a.materialId !== targetMaterial.id);
    onScenarioChange(
      {
        ...scenario,
        materialAdjustments: [
          ...others,
          { materialId: targetMaterial.id, delayHours: 6, availableQtyMultiplier: 0.6 },
        ],
      },
      `Simulated ${targetMaterial.name} delay (+6h ETA, 60% stock)`
    );
  };

  return (
    <section aria-labelledby="whatif-heading" className="surface-card rounded-2xl p-5 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-[#F6E9ED] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FDF2F5] text-[#8F2D4D]">
            <Sliders className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 id="whatif-heading" className="text-base font-bold text-[#1F1D2B]">
              What-If Disruption &amp; Capacity Controls
            </h2>
            <p className="text-xs text-[#574F63]">
              Stress-test shift policies, equipment downtime, supplier delays, or rush order arrivals.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSimulateLineBreakdownPreset}
            className="rounded-xl border border-[#E7D8DD] bg-[#FAF5F6] px-3 py-1.5 text-xs font-semibold text-[#3B3345] transition hover:bg-[#F3E9EC]"
          >
            + Line 1 Breakdown (3h–7h)
          </button>
          <button
            type="button"
            onClick={handleSimulateSupplierDelayPreset}
            className="rounded-xl border border-[#E7D8DD] bg-[#FAF5F6] px-3 py-1.5 text-xs font-semibold text-[#3B3345] transition hover:bg-[#F3E9EC]"
          >
            + Material Delay (+6h / 60%)
          </button>
          <button
            type="button"
            onClick={onInjectRushPreset}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F3C2CF] bg-[#FFF1F4] px-3 py-1.5 text-xs font-semibold text-[#8E1B42] transition hover:bg-[#FDE2E9]"
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            Inject Rush Order (P5)
          </button>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3">
        <ShiftPolicyCard scenario={scenario} onScenarioChange={onScenarioChange} />
        <DowntimeWindowCard machines={machines} scenario={scenario} onScenarioChange={onScenarioChange} />
        <MaterialImpactCard materials={materials} scenario={scenario} onScenarioChange={onScenarioChange} />
      </div>
    </section>
  );
}
