import { useState } from 'react';
import { Edit3, Search, Trash2 } from 'lucide-react';
import type { OrderStatus, ScheduledOrderResult } from '../types/production';

interface OrderImpactTableProps {
  scheduledOrders: ScheduledOrderResult[];
  injectedOrderIds: Set<string>;
  selectedOrderId: string | null;
  onSelectOrder: (orderId: string | null) => void;
  onEditOrder: (orderId: string) => void;
  onDeleteOrder: (orderId: string) => void;
}

type FilterMode = 'ALL' | 'CONFLICTS' | 'ON_TIME';

const STATUS_STYLES: Record<OrderStatus, { label: string; badgeClass: string }> = {
  ON_TIME: {
    label: 'On Time',
    badgeClass: 'border-[#CBE5D6] bg-[#EFFAF4] text-[#1D5E41]',
  },
  LATE: {
    label: 'Late Delivery',
    badgeClass: 'border-[#F4C4D0] bg-[#FFF1F4] text-[#9F1239]',
  },
  BLOCKED_MATERIAL: {
    label: 'Blocked: Material',
    badgeClass: 'border-[#EEA8B9] bg-[#FDE2E8] text-[#881337]',
  },
  CAPACITY_OVERFLOW: {
    label: 'Shift Overflow',
    badgeClass: 'border-amber-300 bg-[#FEF7E6] text-[#8A5006]',
  },
};

export function OrderImpactTable({
  scheduledOrders,
  injectedOrderIds,
  selectedOrderId,
  onSelectOrder,
  onEditOrder,
  onDeleteOrder,
}: OrderImpactTableProps) {
  const [filterMode, setFilterMode] = useState<FilterMode>('ALL');
  const [query, setQuery] = useState<string>('');

  const conflictCount = scheduledOrders.filter((r) => r.status !== 'ON_TIME').length;
  const onTimeCount = scheduledOrders.filter((r) => r.status === 'ON_TIME').length;

  const normalizedQuery = query.trim().toLowerCase();
  const visibleOrders = scheduledOrders.filter((row) => {
    if (filterMode === 'CONFLICTS' && row.status === 'ON_TIME') return false;
    if (filterMode === 'ON_TIME' && row.status !== 'ON_TIME') return false;
    if (!normalizedQuery) return true;
    return (
      row.order.orderCode.toLowerCase().includes(normalizedQuery) ||
      row.order.productName.toLowerCase().includes(normalizedQuery) ||
      (row.assignedMachineName ?? '').toLowerCase().includes(normalizedQuery)
    );
  });

  return (
    <section aria-labelledby="orders-table-heading" className="surface-card rounded-2xl">
      <div className="flex flex-col gap-3 border-b border-[#F6E9ED] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="orders-table-heading" className="text-base font-bold text-[#1F1D2B]">
            Production Orders &amp; Delay Cascade
          </h2>
          <p className="mt-0.5 text-xs text-[#574F63]">
            Sequence order, changeover savings, shift/overtime split, slack margin, and downstream delay causes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#EED9E0] bg-[#FAF4F6] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setFilterMode('ALL')}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                filterMode === 'ALL' ? 'bg-white text-[#1F1D2B] shadow-xs' : 'text-[#5E5469] hover:text-[#1F1D2B]'
              }`}
            >
              All ({scheduledOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('CONFLICTS')}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                filterMode === 'CONFLICTS'
                  ? 'bg-white text-[#9F1239] shadow-xs'
                  : 'text-[#5E5469] hover:text-[#1F1D2B]'
              }`}
            >
              Conflicts ({conflictCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('ON_TIME')}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                filterMode === 'ON_TIME'
                  ? 'bg-white text-[#1D5E41] shadow-xs'
                  : 'text-[#5E5469] hover:text-[#1F1D2B]'
              }`}
            >
              On Time ({onTimeCount})
            </button>
          </div>

          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#85788A]"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Filter orders by code, product, or machine line"
              placeholder="Filter code, product, line..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-48 rounded-xl border border-[#E0CFD5] bg-white py-1.5 pr-2.5 pl-8 text-xs text-[#1F1D2B] placeholder:text-[#8E8293]"
            />
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[#EFE2E6] bg-[#FCF8F7] text-[11px] font-semibold tracking-wider text-[#6E5C6B] uppercase">
              <th scope="col" className="px-4 py-3">Order &amp; Product</th>
              <th scope="col" className="px-4 py-3">Priority / Qty</th>
              <th scope="col" className="px-4 py-3">Line &amp; Window</th>
              <th scope="col" className="px-4 py-3">Setup / Run</th>
              <th scope="col" className="px-4 py-3">Due / Slack</th>
              <th scope="col" className="px-4 py-3">Status</th>
              <th scope="col" className="px-4 py-3">Cascade &amp; Constraint Notes</th>
              <th scope="col" className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F6E9ED]">
            {visibleOrders.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-xs text-[#6E5C6B]">
                  No production orders match the active filter.
                </td>
              </tr>
            ) : (
              visibleOrders.map((row) => {
                const { order } = row;
                const style = STATUS_STYLES[row.status];
                const isSelected = selectedOrderId === order.id;
                const isRush = injectedOrderIds.has(order.id);
                const totalUnits = order.batchSize * order.unitsPerBatch;

                return (
                  <tr
                    key={order.id}
                    onClick={() => onSelectOrder(isSelected ? null : order.id)}
                    className={`cursor-pointer transition ${
                      isSelected ? 'bg-[#FDF2F5]' : 'hover:bg-[#FCF8F7]'
                    }`}
                  >
                    <td className="px-4 py-3 align-top">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          aria-label={`Highlight ${order.orderCode} on timeline`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectOrder(isSelected ? null : order.id);
                          }}
                          className="font-mono-data rounded-sm text-left font-bold text-[#1F1D2B] underline-offset-2 hover:underline"
                        >
                          {order.orderCode}
                        </button>
                        {isRush && (
                          <span className="rounded-sm bg-[#BE185D] px-1.5 py-0.5 text-[10px] font-bold text-white uppercase">
                            Rush
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#574F63]">{order.productName}</div>
                    </td>

                    <td className="font-mono-data px-4 py-3 align-top">
                      <span className="inline-block rounded-md bg-[#F4EEF0] px-1.5 py-0.5 text-xs font-semibold text-[#3B3345]">
                        P{order.priority}
                      </span>
                      <div className="mt-1 text-xs text-[#574F63]">
                        {order.batchSize}&times;{order.unitsPerBatch} ({totalUnits}u)
                      </div>
                    </td>

                    <td className="px-4 py-3 align-top">
                      <div className="font-medium text-[#1F1D2B]">
                        {row.assignedMachineName ?? 'Unassigned'}
                      </div>
                      <div className="font-mono-data text-xs text-[#574F63]">
                        {row.startHour !== null && row.endHour !== null
                          ? `${row.startHour}h–${row.endHour}h`
                          : '—'}
                        {row.overtimeHoursUsed > 0 && (
                          <span className="ml-1 font-semibold text-[#8A5006]">
                            (+{row.overtimeHoursUsed}h OT)
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="font-mono-data px-4 py-3 align-top text-xs text-[#3B3345]">
                      <div>
                        Setup: <strong className="text-[#1F1D2B]">{row.effectiveSetupMinutes}m</strong>
                        {row.effectiveSetupMinutes < order.setupMinutes && (
                          <span className="ml-1 font-semibold text-[#1D5E41]">
                            (-{order.setupMinutes - row.effectiveSetupMinutes}m)
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[#574F63]">Run: {row.runtimeHours}h</div>
                    </td>

                    <td className="font-mono-data px-4 py-3 align-top">
                      <div className="text-xs font-medium text-[#1F1D2B]">Due {order.dueHour}h</div>
                      {row.slackHours !== null ? (
                        <div
                          className={`mt-0.5 text-xs font-bold ${
                            row.latenessHours > 0 ? 'text-[#9F1239]' : 'text-[#1D5E41]'
                          }`}
                        >
                          {row.latenessHours > 0 ? `-${row.latenessHours}h late` : `+${row.slackHours}h slack`}
                        </div>
                      ) : (
                        <div className="mt-0.5 text-xs font-semibold text-[#9F1239]">Blocked</div>
                      )}
                    </td>

                    <td className="px-4 py-3 align-top">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style.badgeClass}`}
                      >
                        {style.label}
                      </span>
                    </td>

                    <td className="max-w-xs px-4 py-3 align-top text-xs text-[#433C4D]">
                      {row.cascadeExplanation}
                    </td>

                    <td className="px-4 py-3 align-top text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Edit ${order.orderCode}`}
                          onClick={() => onEditOrder(order.id)}
                          className="rounded-lg p-1.5 text-[#574F63] hover:bg-[#FAF4F6] hover:text-[#1F1D2B]"
                        >
                          <Edit3 className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${order.orderCode}`}
                          onClick={() => onDeleteOrder(order.id)}
                          className="rounded-lg p-1.5 text-[#6E5C6B] hover:bg-[#FFF1F4] hover:text-[#9F1239]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
