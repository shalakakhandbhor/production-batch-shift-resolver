import { useState } from 'react';
import { AlertCircle, Trash2, Wrench } from 'lucide-react';
import type { Machine, MachineDowntimeWindow, SimulationScenario } from '../../types/production';
import { sanitizeSafeText } from '../../utils/security';

interface DowntimeWindowCardProps {
  machines: Machine[];
  scenario: SimulationScenario;
  onScenarioChange: (next: SimulationScenario, notice?: string) => void;
}

export function DowntimeWindowCard({
  machines,
  scenario,
  onScenarioChange,
}: DowntimeWindowCardProps) {
  const [dtMachineId, setDtMachineId] = useState<string>(machines[0]?.id ?? '');
  const [dtStart, setDtStart] = useState<string>('4');
  const [dtEnd, setDtEnd] = useState<string>('7');
  const [dtReason, setDtReason] = useState<string>('Spindle calibration & preventive check');
  const [dtError, setDtError] = useState<string | null>(null);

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
      reason: sanitizeSafeText(dtReason, 'Unplanned Breakdown', 100),
    };

    onScenarioChange(
      { ...scenario, machineDowntimes: [...scenario.machineDowntimes, newWindow] },
      `Added downtime window on ${machineName} (${start}h–${end}h)`
    );
  };

  const handleRemoveDowntime = (id: string) => {
    onScenarioChange(
      { ...scenario, machineDowntimes: scenario.machineDowntimes.filter((d) => d.id !== id) },
      'Removed machine downtime window'
    );
  };

  return (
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
            maxLength={100}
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
  );
}
