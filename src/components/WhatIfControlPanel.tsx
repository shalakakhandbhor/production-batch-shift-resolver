import { useState } from 'react';
import { AlertCircle, Clock, PackageX, Sliders, Trash2, Wrench, Zap } from 'lucide-react';
import type {
  Machine,
  MachineDowntimeWindow,
  MaterialAdjustment,
  ProductionOrder,
  RawMaterial,
  SimulationScenario,
} from '../types/production';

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
  const [shiftInput, setShiftInput] = useState<string>(
    scenario.shiftHoursOverride !== null ? String(scenario.shiftHoursOverride) : ''
  );
  const [overtimeInput, setOvertimeInput] = useState<string>(
    scenario.maxOvertimeHoursOverride !== null ? String(scenario.maxOvertimeHoursOverride) : ''
  );
  const [prevShiftProp, setPrevShiftProp] = useState<number | null>(scenario.shiftHoursOverride);
  const [prevOtProp, setPrevOtProp] = useState<number | null>(scenario.maxOvertimeHoursOverride);

  if (scenario.shiftHoursOverride !== prevShiftProp) {
    setPrevShiftProp(scenario.shiftHoursOverride);
    setShiftInput(scenario.shiftHoursOverride !== null ? String(scenario.shiftHoursOverride) : '');
  }
  if (scenario.maxOvertimeHoursOverride !== prevOtProp) {
    setPrevOtProp(scenario.maxOvertimeHoursOverride);
    setOvertimeInput(
      scenario.maxOvertimeHoursOverride !== null ? String(scenario.maxOvertimeHoursOverride) : ''
    );
  }

  const [shiftError, setShiftError] = useState<string | null>(null);

  const [dtMachineId, setDtMachineId] = useState<string>(machines[0]?.id ?? '');
  const [dtStart, setDtStart] = useState<string>('4');
  const [dtEnd, setDtEnd] = useState<string>('7');
  const [dtReason, setDtReason] = useState<string>('Spindle calibration & preventive check');
  const [dtError, setDtError] = useState<string | null>(null);

  const [matId, setMatId] = useState<string>(materials[0]?.id ?? '');
  const [matDelay, setMatDelay] = useState<string>('4');
  const [matStockPct, setMatStockPct] = useState<string>('65');
  const [matError, setMatError] = useState<string | null>(null);

  const handleApplyShiftPolicy = () => {
    let nextShift: number | null = null;
    let nextOt: number | null = null;

    if (shiftInput.trim() !== '') {
      const parsed = Number(shiftInput);
      if (!Number.isFinite(parsed) || parsed < 1 || parsed > 24) {
        setShiftError('Regular shift hours must be between 1 and 24 hours.');
        return;
      }
      nextShift = parsed;
    }

    if (overtimeInput.trim() !== '') {
      const parsedOt = Number(overtimeInput);
      if (!Number.isFinite(parsedOt) || parsedOt < 0 || parsedOt > 12) {
        setShiftError('Max overtime hours must be between 0 and 12 hours.');
        return;
      }
      nextOt = parsedOt;
    }

    setShiftError(null);
    onScenarioChange(
      {
        ...scenario,
        shiftHoursOverride: nextShift,
        maxOvertimeHoursOverride: nextOt,
      },
      'Updated plant shift & overtime policy'
    );
  };

  const handleClearShiftPolicy = () => {
    setShiftInput('');
    setOvertimeInput('');
    setShiftError(null);
    onScenarioChange(
      {
        ...scenario,
        shiftHoursOverride: null,
        maxOvertimeHoursOverride: null,
      },
      'Cleared shift & overtime overrides'
    );
  };

  const handleAddDowntime = () => {
    if (!dtMachineId) {
      setDtError('Select a machine line.');
      return;
    }
    const start = Number(dtStart);
    const end = Number(dtEnd);

    if (!Number.isFinite(start) || start < 0 || start > 720) {
      setDtError('Start hour must be between 0 and 720.');
      return;
    }
    if (!Number.isFinite(end) || end <= start || end > 720) {
      setDtError('End hour must be strictly greater than start hour (max 720).');
      return;
    }

    setDtError(null);
    const machineName = machines.find((m) => m.id === dtMachineId)?.name ?? dtMachineId;
    const newWindow: MachineDowntimeWindow = {
      id: `DT-${Date.now()}`,
      machineId: dtMachineId,
      startHour: start,
      endHour: end,
      reason: dtReason.trim() || 'Unplanned Breakdown',
    };

    onScenarioChange(
      {
        ...scenario,
        machineDowntimes: [...scenario.machineDowntimes, newWindow],
      },
      `Added downtime window on ${machineName} (${start}h–${end}h)`
    );
  };

  const handleRemoveDowntime = (id: string) => {
    onScenarioChange(
      {
        ...scenario,
        machineDowntimes: scenario.machineDowntimes.filter((d) => d.id !== id),
      },
      'Removed machine downtime window'
    );
  };

  const handleApplyMaterialAdj = () => {
    if (!matId) {
      setMatError('Select a raw material.');
      return;
    }
    const delay = Number(matDelay);
    const stockPct = Number(matStockPct);

    if (!Number.isFinite(delay) || delay < -48 || delay > 240) {
      setMatError('Restock delay must be between -48h and +240h.');
      return;
    }
    if (!Number.isFinite(stockPct) || stockPct < 0 || stockPct > 500) {
      setMatError('Available stock % must be between 0% and 500%.');
      return;
    }

    setMatError(null);
    const matName = materials.find((m) => m.id === matId)?.name ?? matId;
    const nextAdj: MaterialAdjustment = {
      materialId: matId,
      delayHours: delay,
      availableQtyMultiplier: Math.round((stockPct / 100) * 100) / 100,
    };

    const filtered = scenario.materialAdjustments.filter((a) => a.materialId !== matId);
    onScenarioChange(
      {
        ...scenario,
        materialAdjustments: [...filtered, nextAdj],
      },
      `Updated ${matName} supply (${stockPct}% stock, ${delay >= 0 ? `+${delay}h` : `${delay}h`} ETA)`
    );
  };

  const handleRemoveMaterialAdj = (materialId: string) => {
    onScenarioChange(
      {
        ...scenario,
        materialAdjustments: scenario.materialAdjustments.filter((a) => a.materialId !== materialId),
      },
      'Cleared material supply override'
    );
  };

  const handleRemoveInjectedOrder = (orderId: string) => {
    onScenarioChange(
      {
        ...scenario,
        injectedUrgentOrders: scenario.injectedUrgentOrders.filter((o: ProductionOrder) => o.id !== orderId),
      },
      'Removed injected rush order'
    );
  };

  const handleSimulateLineBreakdownPreset = () => {
    const targetMachine = machines[0];
    if (!targetMachine) return;
    setDtError(null);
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
    setMatError(null);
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
        {/* 1. Shift Hours & Overtime Cap */}
        <div className="rounded-xl border border-[#EFE2E6] bg-[#FCF8F7] p-4">
          <div className="flex items-center gap-1.5 text-sm font-bold text-[#1F1D2B]">
            <Clock className="h-4 w-4 text-[#7D2441]" aria-hidden="true" />
            <span>Shift Hours &amp; Overtime Cap</span>
          </div>
          <p className="mt-1 text-xs text-[#574F63]">
            Override regular shift duration or permissible overtime across all lines.
          </p>

          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="whatif-shift-hrs" className="block text-xs font-semibold text-[#3B3345]">
                Regular Hours (1–24)
              </label>
              <input
                id="whatif-shift-hrs"
                type="number"
                min={1}
                max={24}
                step={0.5}
                placeholder="Default (8h)"
                aria-invalid={shiftError !== null}
                value={shiftInput}
                onChange={(e) => {
                  setShiftInput(e.target.value);
                  if (shiftError) setShiftError(null);
                }}
                className="font-mono-data mt-1 w-full rounded-lg border border-[#E0CFD5] bg-white px-2.5 py-1.5 text-sm text-[#1F1D2B]"
              />
            </div>
            <div>
              <label htmlFor="whatif-ot-hrs" className="block text-xs font-semibold text-[#3B3345]">
                Max Overtime (0–12)
              </label>
              <input
                id="whatif-ot-hrs"
                type="number"
                min={0}
                max={12}
                step={0.5}
                placeholder="Default (2h)"
                aria-invalid={shiftError !== null}
                value={overtimeInput}
                onChange={(e) => {
                  setOvertimeInput(e.target.value);
                  if (shiftError) setShiftError(null);
                }}
                className="font-mono-data mt-1 w-full rounded-lg border border-[#E0CFD5] bg-white px-2.5 py-1.5 text-sm text-[#1F1D2B]"
              />
            </div>
          </div>

          {shiftError && (
            <p role="alert" className="mt-2 flex items-center gap-1 text-xs font-medium text-[#9F1239]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {shiftError}
            </p>
          )}

          <div className="mt-3.5 flex items-center gap-2">
            <button
              type="button"
              onClick={handleApplyShiftPolicy}
              className="rounded-lg bg-[#1F1D2B] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#332F45]"
            >
              Apply Shift Policy
            </button>
            {(scenario.shiftHoursOverride !== null || scenario.maxOvertimeHoursOverride !== null) && (
              <button
                type="button"
                onClick={handleClearShiftPolicy}
                className="rounded-lg border border-[#E0CFD5] bg-white px-2.5 py-1.5 text-xs font-medium text-[#433C4D] hover:bg-[#FAF4F6]"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* 2. Machine Breakdown / Downtime Window */}
        <div className="rounded-xl border border-[#EFE2E6] bg-[#FCF8F7] p-4">
          <div className="flex items-center gap-1.5 text-sm font-bold text-[#1F1D2B]">
            <Wrench className="h-4 w-4 text-[#7D2441]" aria-hidden="true" />
            <span>Machine Breakdown Window</span>
          </div>
          <p className="mt-1 text-xs text-[#574F63]">
            Block an equipment interval to observe queue shifts and cascade delays.
          </p>

          <div className="mt-3 space-y-2.5">
            <div>
              <label htmlFor="whatif-dt-machine" className="block text-xs font-semibold text-[#3B3345]">
                Production Line
              </label>
              <select
                id="whatif-dt-machine"
                value={dtMachineId}
                onChange={(e) => setDtMachineId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E0CFD5] bg-white px-2.5 py-1.5 text-sm text-[#1F1D2B]"
              >
                {machines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="whatif-dt-start" className="block text-xs font-semibold text-[#3B3345]">
                  Start Hour
                </label>
                <input
                  id="whatif-dt-start"
                  type="number"
                  min={0}
                  max={720}
                  step={0.5}
                  aria-invalid={dtError !== null}
                  value={dtStart}
                  onChange={(e) => {
                    setDtStart(e.target.value);
                    if (dtError) setDtError(null);
                  }}
                  className="font-mono-data mt-1 w-full rounded-lg border border-[#E0CFD5] bg-white px-2.5 py-1.5 text-sm text-[#1F1D2B]"
                />
              </div>
              <div>
                <label htmlFor="whatif-dt-end" className="block text-xs font-semibold text-[#3B3345]">
                  End Hour
                </label>
                <input
                  id="whatif-dt-end"
                  type="number"
                  min={0.5}
                  max={720}
                  step={0.5}
                  aria-invalid={dtError !== null}
                  value={dtEnd}
                  onChange={(e) => {
                    setDtEnd(e.target.value);
                    if (dtError) setDtError(null);
                  }}
                  className="font-mono-data mt-1 w-full rounded-lg border border-[#E0CFD5] bg-white px-2.5 py-1.5 text-sm text-[#1F1D2B]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="whatif-dt-reason" className="block text-xs font-semibold text-[#3B3345]">
                Maintenance / Fault Note
              </label>
              <input
                id="whatif-dt-reason"
                type="text"
                value={dtReason}
                onChange={(e) => setDtReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E0CFD5] bg-white px-2.5 py-1.5 text-sm text-[#1F1D2B]"
              />
            </div>
          </div>

          {dtError && (
            <p role="alert" className="mt-2 flex items-center gap-1 text-xs font-medium text-[#9F1239]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {dtError}
            </p>
          )}

          <button
            type="button"
            onClick={handleAddDowntime}
            className="mt-3 rounded-lg bg-[#1F1D2B] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#332F45]"
          >
            Add Downtime Window
          </button>

          {scenario.machineDowntimes.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {scenario.machineDowntimes.map((dt) => {
                const mName = machines.find((m) => m.id === dt.machineId)?.name ?? dt.machineId;
                return (
                  <li
                    key={dt.id}
                    className="flex items-center justify-between rounded-lg border border-[#F4C4D0] bg-[#FFF1F4] px-2.5 py-1 text-xs text-[#881337]"
                  >
                    <span className="truncate">
                      <strong>{mName}</strong>: {dt.startHour}h–{dt.endHour}h ({dt.reason})
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove downtime for ${mName}`}
                      onClick={() => handleRemoveDowntime(dt.id)}
                      className="ml-2 text-[#9F1239] hover:text-[#4C0519]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* 3. Raw Material Delay / Shortage */}
        <div className="rounded-xl border border-[#EFE2E6] bg-[#FCF8F7] p-4">
          <div className="flex items-center gap-1.5 text-sm font-bold text-[#1F1D2B]">
            <PackageX className="h-4 w-4 text-[#7D2441]" aria-hidden="true" />
            <span>Raw Material Delay / Shortage</span>
          </div>
          <p className="mt-1 text-xs text-[#574F63]">
            Adjust supplier restock ETA or opening inventory percentage.
          </p>

          <div className="mt-3 space-y-2.5">
            <div>
              <label htmlFor="whatif-mat-select" className="block text-xs font-semibold text-[#3B3345]">
                Raw Material
              </label>
              <select
                id="whatif-mat-select"
                value={matId}
                onChange={(e) => setMatId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E0CFD5] bg-white px-2.5 py-1.5 text-sm text-[#1F1D2B]"
              >
                {materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="whatif-mat-delay" className="block text-xs font-semibold text-[#3B3345]">
                  Restock Delay (hrs)
                </label>
                <input
                  id="whatif-mat-delay"
                  type="number"
                  min={-48}
                  max={240}
                  step={1}
                  aria-invalid={matError !== null}
                  value={matDelay}
                  onChange={(e) => {
                    setMatDelay(e.target.value);
                    if (matError) setMatError(null);
                  }}
                  className="font-mono-data mt-1 w-full rounded-lg border border-[#E0CFD5] bg-white px-2.5 py-1.5 text-sm text-[#1F1D2B]"
                />
              </div>
              <div>
                <label htmlFor="whatif-mat-pct" className="block text-xs font-semibold text-[#3B3345]">
                  On-Hand Stock (%)
                </label>
                <input
                  id="whatif-mat-pct"
                  type="number"
                  min={0}
                  max={500}
                  step={5}
                  aria-invalid={matError !== null}
                  value={matStockPct}
                  onChange={(e) => {
                    setMatStockPct(e.target.value);
                    if (matError) setMatError(null);
                  }}
                  className="font-mono-data mt-1 w-full rounded-lg border border-[#E0CFD5] bg-white px-2.5 py-1.5 text-sm text-[#1F1D2B]"
                />
              </div>
            </div>
          </div>

          {matError && (
            <p role="alert" className="mt-2 flex items-center gap-1 text-xs font-medium text-[#9F1239]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {matError}
            </p>
          )}

          <button
            type="button"
            onClick={handleApplyMaterialAdj}
            className="mt-3 rounded-lg bg-[#1F1D2B] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#332F45]"
          >
            Apply Material Impact
          </button>

          {(scenario.materialAdjustments.length > 0 || scenario.injectedUrgentOrders.length > 0) && (
            <ul className="mt-3 space-y-1.5">
              {scenario.materialAdjustments.map((adj) => {
                const matName = materials.find((m) => m.id === adj.materialId)?.name ?? adj.materialId;
                return (
                  <li
                    key={adj.materialId}
                    className="flex items-center justify-between rounded-lg border border-amber-300 bg-[#FEF7E6] px-2.5 py-1 text-xs text-[#7C4704]"
                  >
                    <span className="truncate">
                      <strong>{matName}</strong>: {Math.round(adj.availableQtyMultiplier * 100)}% stock,{' '}
                      {adj.delayHours >= 0 ? `+${adj.delayHours}h` : `${adj.delayHours}h`} ETA
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove adjustment for ${matName}`}
                      onClick={() => handleRemoveMaterialAdj(adj.materialId)}
                      className="ml-2 text-[#8A5006] hover:text-[#452702]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
              {scenario.injectedUrgentOrders.map((ord) => (
                <li
                  key={ord.id}
                  className="flex items-center justify-between rounded-lg border border-[#DCD4EE] bg-[#F4F1FA] px-2.5 py-1 text-xs text-[#3E2F66]"
                >
                  <span className="truncate">
                    <strong>Rush {ord.orderCode}</strong> ({ord.productName}, due {ord.dueHour}h)
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove rush order ${ord.orderCode}`}
                    onClick={() => handleRemoveInjectedOrder(ord.id)}
                    className="ml-2 text-[#4C3D75] hover:text-[#23193D]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
