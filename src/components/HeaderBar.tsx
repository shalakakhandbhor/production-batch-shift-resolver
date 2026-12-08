import { ClipboardCopy, Factory, Plus, RotateCcw } from 'lucide-react';
import type { SchedulingHeuristic } from '../types/production';

interface HeaderBarProps {
  plantName: string;
  heuristic: SchedulingHeuristic;
  onHeuristicChange: (heuristic: SchedulingHeuristic) => void;
  onOpenNewOrder: () => void;
  onCopyHandoverBrief: () => void;
  onResetDefaults: () => void;
  hasCustomChanges: boolean;
}

const HEURISTIC_OPTIONS: Array<{
  value: SchedulingHeuristic;
  shortLabel: string;
  hint: string;
}> = [
  {
    value: 'EDD',
    shortLabel: 'Earliest Due Date',
    hint: 'Dispatches ready batches in strict order of nearest customer due hour.',
  },
  {
    value: 'CR_SLACK',
    shortLabel: 'Critical Ratio',
    hint: 'Prioritizes orders with the tightest remaining time-to-work ratio.',
  },
  {
    value: 'SETUP_MIN',
    shortLabel: 'Setup-Minimizing',
    hint: 'Groups matching product families consecutively while safeguarding urgent deadlines.',
  },
];

export function HeaderBar({
  plantName,
  heuristic,
  onHeuristicChange,
  onOpenNewOrder,
  onCopyHandoverBrief,
  onResetDefaults,
  hasCustomChanges,
}: HeaderBarProps) {
  const activeOption = HEURISTIC_OPTIONS.find((opt) => opt.value === heuristic) ?? HEURISTIC_OPTIONS[0];

  const handleRadioKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      const next = HEURISTIC_OPTIONS[(currentIndex + 1) % HEURISTIC_OPTIONS.length];
      onHeuristicChange(next.value);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      const prev =
        HEURISTIC_OPTIONS[(currentIndex - 1 + HEURISTIC_OPTIONS.length) % HEURISTIC_OPTIONS.length];
      onHeuristicChange(prev.value);
    }
  };

  return (
    <header className="border-b border-[#F0DDE3] bg-white/95 backdrop-blur-xs">
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex items-start gap-3.5 sm:gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#EBCAD4] bg-[#FDF2F5] text-[#8F2D4D] shadow-xs sm:h-12 sm:w-12">
              <Factory className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold tracking-widest text-[#6E5C6B] uppercase">
                  {plantName}
                </span>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                    hasCustomChanges
                      ? 'border-amber-300 bg-[#FEF7E6] text-[#8A5006]'
                      : 'border-[#DCECE4] bg-[#EFFAF4] text-[#1D5E41]'
                  }`}
                >
                  {hasCustomChanges ? 'Custom Scenario Active' : 'Baseline Plant Schedule'}
                </span>
              </div>
              <h1 className="font-editorial mt-1.5 text-xl font-semibold tracking-tight text-[#1F1D2B] sm:text-3xl">
                Multi-Constraint Production Batch &amp; Shift Conflict Resolver
              </h1>
              <p className="mt-1 text-sm text-[#574F63]">{activeOption.hint}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={onOpenNewOrder}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F1D2B] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#312D42] sm:px-4 sm:py-2.5 sm:text-sm"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add / Inject Order
            </button>

            <button
              type="button"
              onClick={onCopyHandoverBrief}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DCE0] bg-white px-3.5 py-2 text-xs font-semibold text-[#3B3345] shadow-xs transition hover:bg-[#FAF4F6] sm:py-2.5 sm:text-sm"
            >
              <ClipboardCopy className="h-4 w-4 text-[#7D2441]" aria-hidden="true" />
              Copy Handover Brief
            </button>

            <button
              type="button"
              onClick={onResetDefaults}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition sm:py-2.5 sm:text-sm ${
                hasCustomChanges
                  ? 'border-[#E6B8C6] bg-[#FDF2F5] text-[#7D2441] hover:bg-[#FAE4EB]'
                  : 'border-[#E5DCE0] bg-[#FAF6F4] text-[#433C4D] hover:bg-[#F3ECE9]'
              }`}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reset to Default
            </button>
          </div>
        </div>

        {/* Dispatching Rule Selector */}
        <div className="mt-5 flex flex-col gap-2.5 border-t border-[#F6E9ED] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <span id="dispatch-rule-label" className="text-xs font-semibold tracking-wider text-[#6E5C6B] uppercase">
            Dispatching Rule
          </span>
          <div
            role="radiogroup"
            aria-labelledby="dispatch-rule-label"
            className="inline-flex flex-wrap gap-1 rounded-xl border border-[#EED9E0] bg-[#FAF4F6] p-1"
          >
            {HEURISTIC_OPTIONS.map((opt, idx) => {
              const active = opt.value === heuristic;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onHeuristicChange(opt.value)}
                  onKeyDown={(e) => handleRadioKeyDown(e, idx)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:px-3.5 sm:text-sm ${
                    active
                      ? 'bg-white text-[#1F1D2B] shadow-xs ring-1 ring-[#E6CED6]'
                      : 'text-[#5E5469] hover:text-[#1F1D2B]'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </header>
  );
}
