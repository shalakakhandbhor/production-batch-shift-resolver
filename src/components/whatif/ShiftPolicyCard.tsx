import { useState } from 'react';
import { AlertCircle, Clock } from 'lucide-react';
import type { SimulationScenario } from '../../types/production';

interface ShiftPolicyCardProps {
  scenario: SimulationScenario;
  onScenarioChange: (next: SimulationScenario, notice?: string) => void;
}

export function ShiftPolicyCard({ scenario, onScenarioChange }: ShiftPolicyCardProps) {
  const [shiftInput, setShiftInput] = useState<string>(
    scenario.shiftHoursOverride !== null ? String(scenario.shiftHoursOverride) : ''
  );
  const [overtimeInput, setOvertimeInput] = useState<string>(
    scenario.maxOvertimeHoursOverride !== null ? String(scenario.maxOvertimeHoursOverride) : ''
  );
  const [prevShiftProp, setPrevShiftProp] = useState<number | null>(scenario.shiftHoursOverride);
  const [prevOtProp, setPrevOtProp] = useState<number | null>(scenario.maxOvertimeHoursOverride);
  const [shiftError, setShiftError] = useState<string | null>(null);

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
      { ...scenario, shiftHoursOverride: nextShift, maxOvertimeHoursOverride: nextOt },
      'Updated plant shift & overtime policy'
    );
  };

  const handleClearShiftPolicy = () => {
    setShiftInput('');
    setOvertimeInput('');
    setShiftError(null);
    onScenarioChange(
      { ...scenario, shiftHoursOverride: null, maxOvertimeHoursOverride: null },
      'Cleared shift & overtime overrides'
    );
  };

  return (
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
  );
}
