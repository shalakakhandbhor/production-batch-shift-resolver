import { useState } from 'react';
import { Edit3, X } from 'lucide-react';
import type {
  Machine,
  MachineDowntimeWindow,
  ScheduledOrderResult,
  ShiftDefinition,
  TimelineSegment,
} from '../types/production';

interface ScheduleTimelineProps {
  machines: Machine[];
  shifts: ShiftDefinition[];
  downtimes: MachineDowntimeWindow[];
  segments: TimelineSegment[];
  scheduledOrders: ScheduledOrderResult[];
  shiftHoursOverride: number | null;
  maxOvertimeHoursOverride: number | null;
  selectedOrderId: string | null;
  onSelectOrder: (orderId: string | null) => void;
  onEditOrder: (orderId: string) => void;
}

type HorizonViewMode = 'DAY_1' | 'FULL';

export function ScheduleTimeline({
  machines,
  shifts,
  downtimes,
  segments,
  scheduledOrders,
  shiftHoursOverride,
  maxOvertimeHoursOverride,
  selectedOrderId,
  onSelectOrder,
  onEditOrder,
}: ScheduleTimelineProps) {
  const [viewMode, setViewMode] = useState<HorizonViewMode>('FULL');

  const maxSegmentEnd = segments.reduce((acc, s) => Math.max(acc, s.endHour), 0);
  const maxShiftEnd = shifts.reduce(
    (acc, s) =>
      Math.max(
        acc,
        s.windowStartHour +
          (shiftHoursOverride ?? s.regularHours) +
          (maxOvertimeHoursOverride ?? s.maxOvertimeHours)
      ),
    0
  );
  const fullHorizonHours = Math.max(24, Math.ceil(Math.max(maxSegmentEnd, maxShiftEnd) / 4) * 4);
  const horizonHours = viewMode === 'DAY_1' ? 24 : fullHorizonHours;
  const tickStep = horizonHours <= 24 ? 2 : 4;
  const ticks: number[] = [];
  for (let h = 0; h <= horizonHours; h += tickStep) {
    ticks.push(h);
  }

  const orderMap = new Map(scheduledOrders.map((r) => [r.order.id, r]));
  const selectedResult = selectedOrderId ? orderMap.get(selectedOrderId) ?? null : null;

  return (
    <section aria-labelledby="timeline-heading" className="surface-card rounded-2xl p-5 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-[#F6E9ED] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 id="timeline-heading" className="text-base font-bold text-[#1F1D2B]">
            Production Line &amp; Shift Timeline
          </h2>
          <p className="mt-0.5 text-xs text-[#574F63]">
            Select any scheduled batch block to inspect its due-hour marker, changeover savings, and constraint cascade.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl border border-[#EED9E0] bg-[#FAF4F6] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('DAY_1')}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                viewMode === 'DAY_1' ? 'bg-white text-[#1F1D2B] shadow-xs' : 'text-[#5E5469] hover:text-[#1F1D2B]'
              }`}
            >
              Day 1 (0–24h)
            </button>
            <button
              type="button"
              onClick={() => setViewMode('FULL')}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                viewMode === 'FULL' ? 'bg-white text-[#1F1D2B] shadow-xs' : 'text-[#5E5469] hover:text-[#1F1D2B]'
              }`}
            >
              Full Horizon ({fullHorizonHours}h)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[#3B3345]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs bg-[#2E7D5B]" aria-hidden="true" />
              On-Time Regular
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs border border-[#C6831E] bg-[#FCD88B]" aria-hidden="true" />
              Overtime Segment
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs bg-[#BE185D]" aria-hidden="true" />
              Late Delivery
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="downtime-hatch h-3 w-3 rounded-xs border border-[#F472B6]" aria-hidden="true" />
              Downtime
            </span>
          </div>
        </div>
      </div>

      <p className="mt-2 text-[11px] font-medium text-[#6E5C6B] sm:hidden">
        Swipe horizontally to inspect the full shift horizon.
      </p>

      <div className="mt-3 overflow-x-auto pb-1">
        <div className="min-w-[780px]">
          {/* Shift Window Header Strip */}
          <div className="flex items-center pb-1.5">
            <div className="w-52 shrink-0 pr-3 text-[11px] font-semibold tracking-wider text-[#6E5C6B] uppercase">
              Active Shifts
            </div>
            <div className="relative h-6 flex-1 overflow-hidden">
              {shifts.map((shift) => {
                if (shift.windowStartHour >= horizonHours) return null;
                const reg = shiftHoursOverride ?? shift.regularHours;
                const ot = maxOvertimeHoursOverride ?? shift.maxOvertimeHours;
                const left = (shift.windowStartHour / horizonHours) * 100;
                const width = Math.min(100 - left, ((reg + ot) / horizonHours) * 100);
                if (width <= 0) return null;
                return (
                  <div
                    key={shift.shiftIndex}
                    style={{ left: `${left}%`, width: `${width}%` }}
                    className="absolute inset-y-0 flex items-center overflow-hidden rounded-md border border-[#E6DCE0] bg-[#FAF4F6] px-2 text-[10px] font-semibold text-[#4B4055]"
                  >
                    <span className="truncate">
                      {shift.name} ({shift.windowStartHour}h–{shift.windowStartHour + reg}h)
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Hour Ruler */}
          <div className="flex items-end border-b border-[#EFE2E6] pb-2">
            <div className="w-52 shrink-0 pr-3 text-[11px] font-semibold tracking-wider text-[#6E5C6B] uppercase">
              Machine Line
            </div>
            <div className="relative h-5 flex-1">
              {ticks.map((tick) => {
                const leftPct = (tick / horizonHours) * 100;
                return (
                  <div
                    key={tick}
                    style={{ left: `${leftPct}%` }}
                    className="font-mono-data absolute bottom-0 -translate-x-1/2 text-[11px] font-medium text-[#6E5C6B]"
                  >
                    {tick}h
                  </div>
                );
              })}
            </div>
          </div>

          {/* Machine Rows */}
          <div className="divide-y divide-[#F6E9ED]">
            {machines.map((machine) => {
              const machineSegments = segments.filter(
                (s) => s.machineId === machine.id && s.startHour < horizonHours
              );
              const machineDowntimes = downtimes.filter(
                (d) => d.machineId === machine.id && d.startHour < horizonHours
              );
              const showDuePin =
                selectedResult &&
                selectedResult.assignedMachineId === machine.id &&
                selectedResult.order.dueHour <= horizonHours;

              return (
                <div key={machine.id} className="flex items-center py-3">
                  <div className="w-52 shrink-0 pr-3">
                    <div className="text-sm font-bold text-[#1F1D2B]">{machine.name}</div>
                    <div className="font-mono-data text-[11px] text-[#6E5C6B]">
                      {machine.capacityFactor}x &middot; {shiftHoursOverride ?? machine.shiftHours}h +{' '}
                      {maxOvertimeHoursOverride ?? machine.maxOvertimeHours}h OT
                    </div>
                  </div>

                  <div className="relative h-12 flex-1 overflow-hidden rounded-xl border border-[#EED9E0] bg-[#FAF5F6]">
                    {/* Vertical Tick Gridlines */}
                    {ticks.map((tick) => (
                      <div
                        key={`grid-${tick}`}
                        style={{ left: `${(tick / horizonHours) * 100}%` }}
                        className="pointer-events-none absolute inset-y-0 border-l border-[#EFE2E6]"
                      />
                    ))}

                    {/* Shift Regular & Overtime Background Bands */}
                    {shifts.map((shift) => {
                      if (shift.windowStartHour >= horizonHours) return null;
                      const regHrs = shiftHoursOverride ?? Math.min(shift.regularHours, machine.shiftHours);
                      const otHrs =
                        maxOvertimeHoursOverride ?? Math.min(shift.maxOvertimeHours, machine.maxOvertimeHours);
                      const regLeft = (shift.windowStartHour / horizonHours) * 100;
                      const regWidth = Math.min(100 - regLeft, (regHrs / horizonHours) * 100);
                      const otStart = shift.windowStartHour + regHrs;
                      const otLeft = (otStart / horizonHours) * 100;
                      const otWidth =
                        otStart < horizonHours ? Math.min(100 - otLeft, (otHrs / horizonHours) * 100) : 0;

                      return (
                        <div key={shift.shiftIndex}>
                          {regWidth > 0 && (
                            <div
                              style={{ left: `${regLeft}%`, width: `${regWidth}%` }}
                              className="absolute inset-y-0 border-r border-[#EFE2E6] bg-white/85"
                            />
                          )}
                          {otWidth > 0 && (
                            <div
                              style={{ left: `${otLeft}%`, width: `${otWidth}%` }}
                              className="absolute inset-y-0 border-r border-amber-200 bg-[#FEF7E6]/80"
                            />
                          )}
                        </div>
                      );
                    })}

                    {/* Machine Downtime Windows */}
                    {machineDowntimes.map((dt) => {
                      const left = (dt.startHour / horizonHours) * 100;
                      const clippedEnd = Math.min(dt.endHour, horizonHours);
                      const width = Math.max(0.8, ((clippedEnd - dt.startHour) / horizonHours) * 100);
                      return (
                        <div
                          key={dt.id}
                          style={{ left: `${left}%`, width: `${width}%` }}
                          title={`Downtime: ${dt.reason} (${dt.startHour}h–${dt.endHour}h)`}
                          aria-label={`Downtime on ${machine.name} from ${dt.startHour}h to ${dt.endHour}h: ${dt.reason}`}
                          className="downtime-hatch absolute inset-y-1 z-10 flex items-center justify-center overflow-hidden rounded-md border border-[#E11D48]/50 px-1 text-[10px] font-bold text-[#881337]"
                        >
                          <span className="truncate">DOWN</span>
                        </div>
                      );
                    })}

                    {/* Selected Order Due-Date Marker */}
                    {showDuePin && selectedResult && (
                      <div
                        style={{ left: `${(selectedResult.order.dueHour / horizonHours) * 100}%` }}
                        title={`Due Hour: ${selectedResult.order.dueHour}h`}
                        className="pointer-events-none absolute inset-y-0 z-30 border-l-2 border-dashed border-[#1F1D2B]"
                      >
                        <span className="font-mono-data absolute -top-2.5 -translate-x-1/2 rounded-sm bg-[#1F1D2B] px-1.5 py-0.5 text-[9px] font-bold text-white">
                          Due {selectedResult.order.dueHour}h
                        </span>
                      </div>
                    )}

                    {/* Scheduled Batch Segments */}
                    {machineSegments.map((seg, idx) => {
                      const orderInfo = orderMap.get(seg.orderId);
                      const isLate = orderInfo?.status === 'LATE' || orderInfo?.status === 'CAPACITY_OVERFLOW';
                      const isSelected = selectedOrderId === seg.orderId;
                      const left = (seg.startHour / horizonHours) * 100;
                      const clippedEnd = Math.min(seg.endHour, horizonHours);
                      const width = Math.max(2.2, ((clippedEnd - seg.startHour) / horizonHours) * 100);

                      let colorClass = 'bg-[#2E7D5B] text-white border-[#215C43] hover:bg-[#24664A]';
                      if (isLate && seg.isOvertime) {
                        colorClass = 'bg-[#BE185D] text-white border-amber-300 ring-1 ring-amber-300 hover:bg-[#9D174D]';
                      } else if (isLate) {
                        colorClass = 'bg-[#BE185D] text-white border-[#881337] hover:bg-[#9D174D]';
                      } else if (seg.isOvertime) {
                        colorClass = 'bg-[#FCD88B] text-[#2F2107] border-[#C6831E] hover:bg-[#F7CA68]';
                      }

                      const ariaState = isLate ? 'Late' : seg.isOvertime ? 'Overtime' : 'On Time';

                      return (
                        <button
                          key={`${seg.orderId}-${seg.startHour}-${idx}`}
                          type="button"
                          aria-pressed={isSelected}
                          aria-label={`${seg.orderCode}, ${seg.productName}, ${seg.startHour}h to ${seg.endHour}h, ${ariaState}`}
                          onClick={() => onSelectOrder(isSelected ? null : seg.orderId)}
                          style={{ left: `${left}%`, width: `${width}%` }}
                          title={`${seg.orderCode} (${seg.productName}): ${seg.startHour}h–${seg.endHour}h${seg.isOvertime ? ' [Overtime]' : ''}`}
                          className={`absolute inset-y-1.5 z-20 flex flex-col justify-center overflow-hidden rounded-lg border px-1.5 text-left transition ${colorClass} ${
                            isSelected ? 'ring-2 ring-[#1F1D2B] ring-offset-1' : ''
                          }`}
                        >
                          <span className="font-mono-data truncate text-[11px] font-bold leading-tight">
                            {seg.orderCode}
                          </span>
                          <span className="font-mono-data truncate text-[10px] opacity-90 leading-tight">
                            {seg.startHour}–{seg.endHour}h
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Selected Order Inspector Strip */}
      {selectedResult && (
        <div className="mt-4 flex flex-col justify-between gap-3 rounded-xl border border-[#EBCAD4] bg-[#FDF2F5] p-3.5 sm:flex-row sm:items-center">
          <div className="space-y-1 text-xs text-[#2D1E2F]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-data font-bold text-[#1F1D2B]">{selectedResult.order.orderCode}</span>
              <span className="font-semibold">{selectedResult.order.productName}</span>
              <span className="font-mono-data rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-[#433C4D] ring-1 ring-[#EED9E0]">
                Setup {selectedResult.effectiveSetupMinutes}m &middot; Run {selectedResult.runtimeHours}h &middot; Due{' '}
                {selectedResult.order.dueHour}h
              </span>
            </div>
            <p className="text-[#4B4055]">{selectedResult.cascadeExplanation}</p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onEditOrder(selectedResult.order.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E0CFD5] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1F1D2B] hover:bg-[#FAF4F6]"
            >
              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              Edit Order
            </button>
            <button
              type="button"
              aria-label="Clear selected order"
              onClick={() => onSelectOrder(null)}
              className="rounded-lg p-1.5 text-[#574F63] hover:bg-white hover:text-[#1F1D2B]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
