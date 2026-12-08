import type { PlantDataset, ScheduleSimulationResult, SimulationScenario } from '../types/production';

const HEURISTIC_LABELS: Record<SimulationScenario['heuristic'], string> = {
  EDD: 'Earliest Due Date (EDD)',
  CR_SLACK: 'Critical Ratio & Min Slack (CR_SLACK)',
  SETUP_MIN: 'Setup-Minimizing Grouping (SETUP_MIN)',
};

/**
 * Formats an operational shift handover summary in clean Markdown/plain text
 * for plant supervisors and shift leads.
 */
export function buildShiftHandoverBrief(
  dataset: PlantDataset,
  scenario: SimulationScenario,
  simulation: ScheduleSimulationResult
): string {
  const { summary, machineMetrics, materialSummaries, scheduledOrders, suggestions } = simulation;
  const bottleneckMachine = machineMetrics.find((m) => m.machineId === simulation.bottleneckMachineId);
  const bottleneckMaterial = materialSummaries.find(
    (m) => m.materialId === simulation.bottleneckMaterialId
  );

  const lines: string[] = [
    `# Shift Handover Brief — ${dataset.plantName}`,
    `Dispatching Rule: ${HEURISTIC_LABELS[scenario.heuristic]}`,
    '',
    '## Schedule KPIs',
    `- On-Time Delivery: ${summary.onTimeRatePct}% (${summary.onTimeOrders}/${summary.totalOrders} orders)`,
    `- Schedule Makespan: ${summary.makespanHours}h (Changeover: ${summary.totalSetupHours}h)`,
    `- Shift Overtime: ${summary.totalOvertimeHours}h`,
    `- Due-Date Slip: ${summary.totalLatenessHours}h (${summary.lateOrders} late, ${summary.blockedOrders} blocked)`,
    `- Primary Bottleneck Line: ${
      bottleneckMachine
        ? `${bottleneckMachine.machineName} (${bottleneckMachine.day1PeakLoadPct}% Day 1 peak, ${bottleneckMachine.utilizationPct}% horizon, ${bottleneckMachine.lateOrderCount} late)`
        : 'None'
    }`,
  ];

  if (bottleneckMaterial) {
    lines.push(
      `- Material Watch: ${bottleneckMaterial.name} (Shortage: ${bottleneckMaterial.shortageQty} ${bottleneckMaterial.unit}, Delayed: ${bottleneckMaterial.delayedOrderCodes.join(', ') || 'None'})`
    );
  }

  const disruptions: string[] = [];
  if (scenario.shiftHoursOverride !== null) {
    disruptions.push(`Regular shift hours overridden to ${scenario.shiftHoursOverride}h`);
  }
  if (scenario.maxOvertimeHoursOverride !== null) {
    disruptions.push(`Max overtime cap overridden to ${scenario.maxOvertimeHoursOverride}h`);
  }
  for (const dt of scenario.machineDowntimes) {
    const machineName = dataset.machines.find((m) => m.id === dt.machineId)?.name ?? dt.machineId;
    disruptions.push(`Downtime on ${machineName}: ${dt.startHour}h–${dt.endHour}h (${dt.reason})`);
  }
  for (const adj of scenario.materialAdjustments) {
    const matName = dataset.materials.find((m) => m.id === adj.materialId)?.name ?? adj.materialId;
    disruptions.push(
      `Material adjustment on ${matName}: ${Math.round(adj.availableQtyMultiplier * 100)}% opening stock, ${adj.delayHours >= 0 ? `+${adj.delayHours}h` : `${adj.delayHours}h`} restock ETA`
    );
  }
  for (const rush of scenario.injectedUrgentOrders) {
    disruptions.push(`Injected Rush Order ${rush.orderCode} (${rush.productName}, due ${rush.dueHour}h)`);
  }

  if (disruptions.length > 0) {
    lines.push('', '## Active Scenario Overrides & Disruptions');
    for (const item of disruptions) {
      lines.push(`- ${item}`);
    }
  }

  const impactedOrders = scheduledOrders.filter((o) => o.status !== 'ON_TIME');
  lines.push('', '## Impacted Orders');
  if (impactedOrders.length === 0) {
    lines.push('- All active orders meet their scheduled due hours.');
  } else {
    for (const item of impactedOrders) {
      lines.push(`- ${item.order.orderCode} (${item.status}): ${item.cascadeExplanation}`);
    }
  }

  if (suggestions.length > 0) {
    lines.push('', '## Recommended Mitigations');
    for (const sug of suggestions.slice(0, 5)) {
      lines.push(`- [${sug.severity.toUpperCase()}] ${sug.title} (~${sug.estimatedHoursSaved}h recoverable)`);
    }
  }

  return lines.join('\n');
}
