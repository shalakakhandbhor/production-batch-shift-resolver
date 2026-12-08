import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { useProductionWorkspace } from './hooks/useProductionWorkspace';
import { sanitizeSafeUrl } from './utils/security';
import { HeaderBar } from './components/HeaderBar';
import { KpiSummaryStrip } from './components/KpiSummaryStrip';
import { WhatIfControlPanel } from './components/WhatIfControlPanel';
import { ScheduleTimeline } from './components/ScheduleTimeline';
import { BottleneckAndFixes } from './components/BottleneckAndFixes';
import { OrderImpactTable } from './components/OrderImpactTable';
import { MaterialLedgerPanel } from './components/MaterialLedgerPanel';
import { OrderEditorModal } from './components/OrderEditorModal';

export default function App() {
  const {
    dataset,
    scenario,
    setScenario,
    simulation,
    baselineSimulation,
    hasCustomChanges,
    injectedOrderIds,
    selectedOrderId,
    setSelectedOrderId,
    modalOpen,
    setModalOpen,
    setEditingOrderId,
    editingOrder,
    actionNotice,
    setActionNotice,
    handoverPreviewText,
    setHandoverPreviewText,
    handleHeuristicChange,
    handleResetDefaults,
    handleInjectRushPreset,
    handleSaveOrder,
    handleDeleteOrder,
    handleApplySuggestion,
    handleCopyHandoverBrief,
  } = useProductionWorkspace();

  const baselineBottleneckMachineName =
    baselineSimulation.machineMetrics.find(
      (m) => m.machineId === baselineSimulation.bottleneckMachineId
    )?.machineName ?? null;

  const safeRepoUrl = sanitizeSafeUrl('https://github.com/shalakakhandbhor/production-batch-shift-resolver');

  return (
    <div className="min-h-screen bg-[#FFFBF8] text-[#1F1D2B]">
      <HeaderBar
        plantName={dataset.plantName}
        heuristic={scenario.heuristic}
        onHeuristicChange={handleHeuristicChange}
        onOpenNewOrder={() => {
          setEditingOrderId(null);
          setModalOpen(true);
        }}
        onCopyHandoverBrief={handleCopyHandoverBrief}
        onResetDefaults={handleResetDefaults}
        hasCustomChanges={hasCustomChanges}
      />

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {actionNotice && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between gap-3 rounded-xl border border-[#CBE5D6] bg-[#EFFAF4] px-4 py-3 text-xs font-medium text-[#15442F]"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1D5E41]" aria-hidden="true" />
              <span>{actionNotice}</span>
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setActionNotice(null)}
              className="rounded-lg p-1 text-[#1D5E41] hover:bg-[#DCF4E7]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {handoverPreviewText && (
          <section
            aria-label="Shift Handover Brief"
            className="surface-card rounded-2xl p-4 sm:p-5"
          >
            <div className="flex items-center justify-between border-b border-[#F6E9ED] pb-2.5">
              <h2 className="text-sm font-bold text-[#1F1D2B]">Shift Handover Brief</h2>
              <button
                type="button"
                aria-label="Close handover brief"
                onClick={() => setHandoverPreviewText(null)}
                className="rounded-lg p-1 text-[#574F63] hover:bg-[#FAF4F6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <textarea
              readOnly
              aria-label="Shift handover summary text"
              rows={10}
              value={handoverPreviewText}
              onFocus={(e) => e.currentTarget.select()}
              className="font-mono-data mt-3 w-full rounded-xl border border-[#E0CFD5] bg-[#FCF8F7] p-3 text-xs text-[#1F1D2B]"
            />
          </section>
        )}

        {simulation.validationIssues.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-amber-300 bg-[#FEF7E6] p-4 text-xs text-[#7C4704]"
          >
            <div className="flex items-center gap-2 font-bold">
              <AlertTriangle className="h-4 w-4 text-[#8A5006]" aria-hidden="true" />
              <span>Input Safeguards Applied</span>
            </div>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
              {simulation.validationIssues.map((issue, idx) => (
                <li key={`${issue.field}-${idx}`}>
                  <strong>{issue.field}:</strong> {issue.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        <KpiSummaryStrip
          summary={simulation.summary}
          baselineSummary={baselineSimulation.summary}
          baselineBottleneckMachineName={baselineBottleneckMachineName}
          hasCustomChanges={hasCustomChanges}
          machineMetrics={simulation.machineMetrics}
          materialSummaries={simulation.materialSummaries}
          bottleneckMachineId={simulation.bottleneckMachineId}
          bottleneckMaterialId={simulation.bottleneckMaterialId}
        />

        <WhatIfControlPanel
          machines={dataset.machines}
          materials={dataset.materials}
          scenario={scenario}
          onScenarioChange={setScenario}
          onInjectRushPreset={handleInjectRushPreset}
        />

        <ScheduleTimeline
          machines={dataset.machines}
          shifts={dataset.shifts}
          downtimes={scenario.machineDowntimes}
          segments={simulation.timelineSegments}
          scheduledOrders={simulation.scheduledOrders}
          shiftHoursOverride={scenario.shiftHoursOverride}
          maxOvertimeHoursOverride={scenario.maxOvertimeHoursOverride}
          selectedOrderId={selectedOrderId}
          onSelectOrder={setSelectedOrderId}
          onEditOrder={(id) => {
            setEditingOrderId(id);
            setModalOpen(true);
          }}
        />

        <BottleneckAndFixes
          machineMetrics={simulation.machineMetrics}
          suggestions={simulation.suggestions}
          onApplySuggestion={handleApplySuggestion}
        />

        <OrderImpactTable
          scheduledOrders={simulation.scheduledOrders}
          injectedOrderIds={injectedOrderIds}
          selectedOrderId={selectedOrderId}
          onSelectOrder={setSelectedOrderId}
          onEditOrder={(id) => {
            setEditingOrderId(id);
            setModalOpen(true);
          }}
          onDeleteOrder={handleDeleteOrder}
        />

        <MaterialLedgerPanel materials={simulation.materialSummaries} />
      </main>

      <footer className="border-t border-[#F0DDE3] bg-white/80">
        <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-4 text-xs text-[#6E5C6B] sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span>{dataset.plantName} &middot; Deterministic Multi-Constraint Shift &amp; Batch Planner</span>
          <div className="flex flex-wrap items-center gap-3">
            <span>Changes save automatically in local browser storage.</span>
            {safeRepoUrl && (
              <a
                href={safeRepoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#7D2441] underline underline-offset-2 hover:text-[#1F1D2B]"
              >
                Source Repository
              </a>
            )}
          </div>
        </div>
      </footer>

      {modalOpen && (
        <OrderEditorModal
          initialOrder={editingOrder}
          machines={dataset.machines}
          materials={dataset.materials}
          onClose={() => {
            setModalOpen(false);
            setEditingOrderId(null);
          }}
          onSave={handleSaveOrder}
        />
      )}
    </div>
  );
}
