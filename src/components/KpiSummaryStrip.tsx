import { AlertTriangle, CheckCircle2, Clock, Flame, Gauge } from 'lucide-react';
import type { MachineUtilizationMetric, MaterialLedgerSummary, ScheduleSummaryMetrics } from '../types/production';

interface KpiSummaryStripProps {
  summary: ScheduleSummaryMetrics;
  baselineSummary: ScheduleSummaryMetrics;
  baselineBottleneckMachineName: string | null;
  hasCustomChanges: boolean;
  machineMetrics: MachineUtilizationMetric[];
  materialSummaries: MaterialLedgerSummary[];
  bottleneckMachineId: string | null;
  bottleneckMaterialId: string | null;
}

function formatDelta(delta: number, unit: string, lowerIsBetter = false): { text: string; tone: string } | null {
  const rounded = Math.round(delta * 100) / 100;
  if (Math.abs(rounded) < 0.05) return null;
  const sign = rounded > 0 ? '+' : '';
  const improved = lowerIsBetter ? rounded < 0 : rounded > 0;
  return {
    text: `${sign}${rounded}${unit} vs baseline`,
    tone: improved ? 'text-[#1D5E41]' : 'text-[#9F1239]',
  };
}

export function KpiSummaryStrip({
  summary,
  baselineSummary,
  baselineBottleneckMachineName,
  hasCustomChanges,
  machineMetrics,
  materialSummaries,
  bottleneckMachineId,
  bottleneckMaterialId,
}: KpiSummaryStripProps) {
  const bottleneckMachine = machineMetrics.find((m) => m.machineId === bottleneckMachineId);
  const bottleneckMaterial = materialSummaries.find((m) => m.materialId === bottleneckMaterialId);

  const onTimeTone =
    summary.onTimeRatePct >= 85
      ? 'text-[#1D5E41]'
      : summary.onTimeRatePct >= 60
        ? 'text-[#8A5006]'
        : 'text-[#9F1239]';

  const onTimeDelta = hasCustomChanges
    ? formatDelta(summary.onTimeRatePct - baselineSummary.onTimeRatePct, '%', false)
    : null;
  const makespanDelta = hasCustomChanges
    ? formatDelta(summary.makespanHours - baselineSummary.makespanHours, 'h', true)
    : null;
  const overtimeDelta = hasCustomChanges
    ? formatDelta(summary.totalOvertimeHours - baselineSummary.totalOvertimeHours, 'h', true)
    : null;
  const latenessDelta = hasCustomChanges
    ? formatDelta(summary.totalLatenessHours - baselineSummary.totalLatenessHours, 'h', true)
    : null;

  const bottleneckShifted =
    hasCustomChanges &&
    baselineBottleneckMachineName !== null &&
    bottleneckMachine?.machineName !== baselineBottleneckMachineName;

  return (
    <section aria-label="Plant Schedule Summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
      <div className="surface-card rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-[#6E5C6B] uppercase">
            On-Time Delivery
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EFFAF4] text-[#1D5E41]">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className={`font-mono-data mt-2 text-2xl font-bold ${onTimeTone}`}>{summary.onTimeRatePct}%</p>
        <p className="mt-1 text-xs text-[#574F63]">
          {summary.onTimeOrders} of {summary.totalOrders} orders on schedule
        </p>
        {onTimeDelta && <p className={`mt-1 text-[11px] font-semibold ${onTimeDelta.tone}`}>{onTimeDelta.text}</p>}
      </div>

      <div className="surface-card rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-[#6E5C6B] uppercase">
            Schedule Makespan
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F4F1FA] text-[#4C3D75]">
            <Clock className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="font-mono-data mt-2 text-2xl font-bold text-[#1F1D2B]">{summary.makespanHours}h</p>
        <p className="mt-1 text-xs text-[#574F63]">
          Includes {summary.totalSetupHours}h changeover time
        </p>
        {makespanDelta && (
          <p className={`mt-1 text-[11px] font-semibold ${makespanDelta.tone}`}>{makespanDelta.text}</p>
        )}
      </div>

      <div className="surface-card rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-[#6E5C6B] uppercase">
            Shift Overtime
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#FEF7E6] text-[#8A5006]">
            <Flame className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="font-mono-data mt-2 text-2xl font-bold text-[#1F1D2B]">{summary.totalOvertimeHours}h</p>
        <p className="mt-1 text-xs text-[#574F63]">Across all active production lines</p>
        {overtimeDelta && (
          <p className={`mt-1 text-[11px] font-semibold ${overtimeDelta.tone}`}>{overtimeDelta.text}</p>
        )}
      </div>

      <div className="surface-card rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-[#6E5C6B] uppercase">
            Due-Date Slip
          </span>
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-lg ${
              summary.lateOrders + summary.blockedOrders > 0
                ? 'bg-[#FFF1F3] text-[#9F1239]'
                : 'bg-[#FAF6F4] text-[#6E5C6B]'
            }`}
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p
          className={`font-mono-data mt-2 text-2xl font-bold ${
            summary.totalLatenessHours > 0 || summary.blockedOrders > 0 ? 'text-[#9F1239]' : 'text-[#1F1D2B]'
          }`}
        >
          {summary.totalLatenessHours}h
        </p>
        <p className="mt-1 text-xs text-[#574F63]">
          {summary.lateOrders} late &middot; {summary.blockedOrders} blocked
        </p>
        {latenessDelta && (
          <p className={`mt-1 text-[11px] font-semibold ${latenessDelta.tone}`}>{latenessDelta.text}</p>
        )}
      </div>

      <div className="surface-card rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-[#6E5C6B] uppercase">
            Primary Bottleneck
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#FDF2F5] text-[#8F2D4D]">
            <Gauge className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="mt-2 truncate text-base font-bold text-[#1F1D2B]">
          {bottleneckMachine ? bottleneckMachine.machineName : 'None detected'}
        </p>
        <p className="mt-1 truncate text-xs text-[#574F63]">
          {bottleneckMachine
            ? `${bottleneckMachine.utilizationPct}% load · ${bottleneckMachine.lateOrderCount} late`
            : 'No active line load'}
        </p>
        {bottleneckShifted && (
          <p className="mt-1 truncate text-[11px] font-semibold text-[#7D2441]">
            Shifted from {baselineBottleneckMachineName}
          </p>
        )}
        {bottleneckMaterial && (
          <p className="mt-0.5 truncate text-[11px] font-semibold text-[#8A5006]">
            Material watch: {bottleneckMaterial.name}
          </p>
        )}
      </div>
    </section>
  );
}
