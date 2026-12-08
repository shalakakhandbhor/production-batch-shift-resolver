import { Boxes } from 'lucide-react';
import type { MaterialLedgerSummary } from '../types/production';

interface MaterialLedgerPanelProps {
  materials: MaterialLedgerSummary[];
}

export function MaterialLedgerPanel({ materials }: MaterialLedgerPanelProps) {
  return (
    <section
      aria-labelledby="material-ledger-heading"
      className="surface-card rounded-2xl p-5 sm:p-6"
    >
      <div className="flex items-center gap-2.5 border-b border-[#F6E9ED] pb-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EFFAF4] text-[#1D5E41]">
          <Boxes className="h-4 w-4" aria-hidden="true" />
        </span>
        <div>
          <h2 id="material-ledger-heading" className="text-base font-bold text-[#1F1D2B]">
            Raw Material Inventory &amp; Restock Ledger
          </h2>
          <p className="mt-0.5 text-xs text-[#574F63]">
            Tracks opening stock, supplier restock ETAs, reorder thresholds, and impacted production batches.
          </p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {materials.map((mat) => {
          const hasShortage = mat.shortageQty > 0;
          const cardBorder = hasShortage
            ? 'border-[#F4C4D0] bg-[#FFF1F4]/75'
            : mat.belowReorderThreshold
              ? 'border-amber-300 bg-[#FEF7E6]/65'
              : 'border-[#EFE2E6] bg-[#FCF8F7]';

          return (
            <div key={mat.materialId} className={`rounded-xl border p-4 ${cardBorder}`}>
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-bold text-[#1F1D2B]">{mat.name}</h3>
                {hasShortage ? (
                  <span className="shrink-0 rounded-full bg-[#BE185D] px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                    Shortage
                  </span>
                ) : mat.belowReorderThreshold ? (
                  <span className="shrink-0 rounded-full bg-[#FCD88B] px-2 py-0.5 text-[10px] font-bold text-[#2F2107] uppercase">
                    Low Stock
                  </span>
                ) : (
                  <span className="shrink-0 rounded-full bg-[#DCF4E7] px-2 py-0.5 text-[10px] font-bold text-[#1D5E41] uppercase">
                    Healthy
                  </span>
                )}
              </div>

              <dl className="font-mono-data mt-3 space-y-1.5 text-xs text-[#3B3345]">
                <div className="flex justify-between">
                  <dt className="font-sans text-[#6E5C6B]">Opening Stock</dt>
                  <dd className="font-semibold text-[#1F1D2B]">
                    {mat.initialAvailableQty} {mat.unit}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="font-sans text-[#6E5C6B]">Restock (+ETA)</dt>
                  <dd className="font-semibold text-[#1F1D2B]">
                    +{mat.restockQty} @ {mat.effectiveRestockEtaHour}h
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="font-sans text-[#6E5C6B]">Total Demand</dt>
                  <dd className="font-semibold text-[#1F1D2B]">
                    {mat.totalRequiredQty} {mat.unit}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-[#EFE2E6] pt-1.5">
                  <dt className="font-sans text-[#6E5C6B]">Ending Balance</dt>
                  <dd className={`font-bold ${mat.belowReorderThreshold ? 'text-[#8A5006]' : 'text-[#1F1D2B]'}`}>
                    {mat.remainingQtyAfterHorizon} {mat.unit}
                  </dd>
                </div>
              </dl>

              {mat.delayedOrderCodes.length > 0 && (
                <p className="font-mono-data mt-2.5 rounded-lg bg-white/95 px-2.5 py-1.5 text-[11px] font-medium text-[#9F1239] ring-1 ring-[#F4C4D0]">
                  Impacted: {mat.delayedOrderCodes.join(', ')}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
