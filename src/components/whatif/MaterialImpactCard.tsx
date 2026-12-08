import { useState } from 'react';
import { AlertCircle, PackageX, Trash2 } from 'lucide-react';
import type { MaterialAdjustment, ProductionOrder, RawMaterial, SimulationScenario } from '../../types/production';

interface MaterialImpactCardProps {
  materials: RawMaterial[];
  scenario: SimulationScenario;
  onScenarioChange: (next: SimulationScenario, notice?: string) => void;
}

export function MaterialImpactCard({
  materials,
  scenario,
  onScenarioChange,
}: MaterialImpactCardProps) {
  const [matId, setMatId] = useState<string>(materials[0]?.id ?? '');
  const [matDelay, setMatDelay] = useState<string>('4');
  const [matStockPct, setMatStockPct] = useState<string>('65');
  const [matError, setMatError] = useState<string | null>(null);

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
      { ...scenario, materialAdjustments: [...filtered, nextAdj] },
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

  return (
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
  );
}
