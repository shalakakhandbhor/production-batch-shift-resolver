import { AlertOctagon, ArrowRight, CheckCircle2, Lightbulb } from 'lucide-react';
import type { MachineUtilizationMetric, ResolutionSuggestion } from '../types/production';

interface BottleneckAndFixesProps {
  machineMetrics: MachineUtilizationMetric[];
  suggestions: ResolutionSuggestion[];
  onApplySuggestion: (suggestion: ResolutionSuggestion) => void;
}

const SEVERITY_BADGE: Record<ResolutionSuggestion['severity'], string> = {
  high: 'bg-[#FFF1F4] text-[#9F1239] border-[#F4C4D0]',
  medium: 'bg-[#FEF7E6] text-[#8A5006] border-amber-300',
  low: 'bg-[#F4F1FA] text-[#4C3D75] border-[#DCD4EE]',
};

export function BottleneckAndFixes({
  machineMetrics,
  suggestions,
  onApplySuggestion,
}: BottleneckAndFixesProps) {
  return (
    <section className="grid grid-cols-1 gap-6 lg:grid-cols-2" aria-label="Bottlenecks and Conflict Resolutions">
      {/* Left: Machine Load & Bottleneck Diagnostics */}
      <div className="surface-card rounded-2xl p-5 sm:p-6">
        <div className="border-b border-[#F6E9ED] pb-3">
          <h2 className="text-base font-bold text-[#1F1D2B]">Line Utilization &amp; Bottleneck Load</h2>
          <p className="mt-0.5 text-xs text-[#574F63]">
            Tracks Day 1 peak shift load alongside full-horizon capacity to pinpoint constrained lines.
          </p>
        </div>

        <div className="mt-4 space-y-3.5">
          {machineMetrics.map((metric) => (
            <div
              key={metric.machineId}
              className={`rounded-xl border p-3.5 ${
                metric.isBottleneck ? 'border-amber-300 bg-[#FEF7E6]/75' : 'border-[#EFE2E6] bg-[#FCF8F7]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-[#1F1D2B]">{metric.machineName}</span>
                  {metric.isBottleneck && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-[#7C4704]">
                      <AlertOctagon className="h-3 w-3" aria-hidden="true" />
                      Bottleneck Line
                    </span>
                  )}
                </div>
                <div className="font-mono-data text-right">
                  <span className="text-sm font-bold text-[#1F1D2B]">
                    {metric.day1PeakLoadPct}% Day 1 peak
                  </span>
                  <span className="ml-2 text-xs text-[#6E5C6B]">({metric.utilizationPct}% horizon)</span>
                </div>
              </div>

              <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#EFE2E6]">
                <div
                  style={{ width: `${Math.min(100, metric.day1PeakLoadPct)}%` }}
                  className={`h-full rounded-full transition-all ${
                    metric.isBottleneck
                      ? 'bg-[#D97706]'
                      : metric.day1PeakLoadPct >= 85
                        ? 'bg-[#C45B7B]'
                        : 'bg-[#2E7D5B]'
                  }`}
                />
              </div>

              <div className="font-mono-data mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#574F63]">
                <span>
                  Active: <strong className="text-[#1F1D2B]">{metric.busyHours}h</strong> /{' '}
                  {metric.availableCalendarHours}h
                </span>
                <span>
                  Overtime: <strong className="text-[#1F1D2B]">{metric.overtimeHoursUsed}h</strong>
                </span>
                <span>
                  Downtime: <strong className="text-[#1F1D2B]">{metric.downtimeHours}h</strong>
                </span>
                <span>
                  Orders: <strong className="text-[#1F1D2B]">{metric.assignedOrderCount}</strong> (
                  <span className={metric.lateOrderCount > 0 ? 'font-semibold text-[#9F1239]' : ''}>
                    {metric.lateOrderCount} late
                  </span>
                  )
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Right: Actionable Conflict Resolutions */}
      <div className="surface-card rounded-2xl p-5 sm:p-6">
        <div className="flex items-center gap-2.5 border-b border-[#F6E9ED] pb-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FEF7E6] text-[#8A5006]">
            <Lightbulb className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-bold text-[#1F1D2B]">Actionable Conflict Resolutions</h2>
            <p className="mt-0.5 text-xs text-[#574F63]">
              One-click schedule mitigations derived from active bottlenecks, restock waits, and shift slips.
            </p>
          </div>
        </div>

        {suggestions.length === 0 ? (
          <div className="mt-6 flex flex-col items-center justify-center rounded-xl border border-[#DCECE4] bg-[#EFFAF4] p-6 text-center">
            <CheckCircle2 className="h-8 w-8 text-[#1D5E41]" aria-hidden="true" />
            <p className="mt-2 text-sm font-bold text-[#15442F]">All active orders clear constraints cleanly</p>
            <p className="mt-1 text-xs text-[#2B6349]">
              No due-date slips, material deficits, or shift overflows detected in the current scenario.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {suggestions.map((sug) => (
              <div
                key={sug.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-[#EFE2E6] bg-[#FCF8F7] p-3.5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${SEVERITY_BADGE[sug.severity]}`}
                    >
                      {sug.severity} priority
                    </span>
                    <span className="font-mono-data text-xs font-semibold text-[#1D5E41]">
                      ~{sug.estimatedHoursSaved}h recoverable
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-sm font-bold text-[#1F1D2B]">{sug.title}</h3>
                  <p className="mt-0.5 text-xs text-[#574F63]">{sug.description}</p>
                </div>

                <button
                  type="button"
                  onClick={() => onApplySuggestion(sug)}
                  className="inline-flex shrink-0 items-center justify-center gap-1 rounded-xl bg-[#1F1D2B] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#332F45]"
                >
                  Apply Fix
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
