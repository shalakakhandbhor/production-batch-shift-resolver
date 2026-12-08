import { useEffect, useRef, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import type { Machine, ProductionOrder, RawMaterial } from '../types/production';
import { validateOrder } from '../engine/validators';
import { sanitizeSafeText } from '../utils/security';

interface OrderFormDraft {
  initialId?: string;
  orderCode: string;
  productName: string;
  productFamily: string;
  batchSize: string;
  unitsPerBatch: string;
  setupMinutes: string;
  runtimePerUnit: string;
  dueHour: string;
  priority: string;
  primaryMaterialId: string;
  materialQtyPerUnit: string;
  selectedMachines: string[];
}

function checkNumericRange(
  raw: string,
  min: number,
  max: number,
  message: string,
  errors: string[]
): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) {
    errors.push(message);
  }
  return num;
}

function buildOrderFromDraft(
  draft: OrderFormDraft,
  materials: RawMaterial[],
  machines: Machine[]
): { errors: string[]; sanitized?: ProductionOrder } {
  const errors: string[] = [];
  const cleanCode = sanitizeSafeText(draft.orderCode, '', 48);
  const cleanProduct = sanitizeSafeText(draft.productName, '', 96);
  const cleanFamily = sanitizeSafeText(draft.productFamily, cleanProduct, 64);

  if (!cleanCode) errors.push('Order code is required.');
  if (!cleanProduct) errors.push('Product name is required.');

  const parsedBatch = checkNumericRange(draft.batchSize, 1, 500, 'Batch size must be between 1 and 500.', errors);
  const parsedUnits = checkNumericRange(draft.unitsPerBatch, 1, 10000, 'Units per batch must be between 1 and 10,000.', errors);
  const parsedSetup = checkNumericRange(draft.setupMinutes, 0, 1440, 'Setup minutes must be between 0 and 1,440.', errors);
  const parsedRuntime = checkNumericRange(draft.runtimePerUnit, 0.05, 600, 'Runtime per unit must be between 0.05 and 600 minutes.', errors);
  const parsedDue = checkNumericRange(draft.dueHour, 0.5, 720, 'Due hour must be between 0.5h and 720h.', errors);
  const parsedPriority = checkNumericRange(draft.priority, 1, 5, 'Priority must be between 1 and 5.', errors);
  const parsedMatQty = checkNumericRange(draft.materialQtyPerUnit, 0, 10000, 'Material quantity per unit must be between 0 and 10,000.', errors);

  if (errors.length > 0) return { errors };

  const candidate: ProductionOrder = {
    id: draft.initialId ?? `ORD-${Date.now()}`,
    orderCode: cleanCode,
    productName: cleanProduct,
    productFamily: cleanFamily || cleanProduct,
    batchSize: Math.round(parsedBatch),
    unitsPerBatch: Math.round(parsedUnits),
    setupMinutes: parsedSetup,
    runtimeMinutesPerUnit: parsedRuntime,
    dueHour: parsedDue,
    priority: Math.round(parsedPriority) as 1 | 2 | 3 | 4 | 5,
    materialRequirements:
      draft.primaryMaterialId && parsedMatQty > 0
        ? [{ materialId: draft.primaryMaterialId, qtyPerUnit: parsedMatQty }]
        : [],
    compatibleMachineIds: draft.selectedMachines.length > 0 ? draft.selectedMachines : undefined,
  };

  const validation = validateOrder(
    candidate,
    new Set(materials.map((m) => m.id)),
    new Set(machines.map((m) => m.id))
  );

  if (!validation.valid) {
    return { errors: validation.errors.map((err) => err.message) };
  }
  return { errors: [], sanitized: validation.sanitized };
}

interface OrderEditorModalProps {
  initialOrder: ProductionOrder | null;
  machines: Machine[];
  materials: RawMaterial[];
  onClose: () => void;
  onSave: (order: ProductionOrder, asUrgentInjection: boolean) => void;
}

export function OrderEditorModal({
  initialOrder,
  machines,
  materials,
  onClose,
  onSave,
}: OrderEditorModalProps) {
  const isEditing = initialOrder !== null;
  const codeInputRef = useRef<HTMLInputElement | null>(null);

  const [orderCode, setOrderCode] = useState<string>(
    initialOrder?.orderCode ?? `WO-${Math.floor(2500 + Math.random() * 400)}`
  );
  const [productName, setProductName] = useState<string>(initialOrder?.productName ?? 'Valve Housing V4');
  const [productFamily, setProductFamily] = useState<string>(initialOrder?.productFamily ?? 'Valve-Series');
  const [batchSize, setBatchSize] = useState<string>(String(initialOrder?.batchSize ?? 3));
  const [unitsPerBatch, setUnitsPerBatch] = useState<string>(String(initialOrder?.unitsPerBatch ?? 30));
  const [setupMinutes, setSetupMinutes] = useState<string>(String(initialOrder?.setupMinutes ?? 35));
  const [runtimePerUnit, setRuntimePerUnit] = useState<string>(String(initialOrder?.runtimeMinutesPerUnit ?? 2.0));
  const [dueHour, setDueHour] = useState<string>(String(initialOrder?.dueHour ?? 10));
  const [priority, setPriority] = useState<string>(String(initialOrder?.priority ?? 4));
  const [primaryMaterialId, setPrimaryMaterialId] = useState<string>(
    initialOrder?.materialRequirements[0]?.materialId ?? materials[0]?.id ?? ''
  );
  const [materialQtyPerUnit, setMaterialQtyPerUnit] = useState<string>(
    String(initialOrder?.materialRequirements[0]?.qtyPerUnit ?? 1.5)
  );
  const [selectedMachines, setSelectedMachines] = useState<string[]>(
    initialOrder?.compatibleMachineIds ?? []
  );
  const [asRush, setAsRush] = useState<boolean>(!isEditing);
  const [formErrors, setFormErrors] = useState<string[]>([]);

  useEffect(() => {
    codeInputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const toggleMachine = (machineId: string) => {
    setSelectedMachines((prev) =>
      prev.includes(machineId) ? prev.filter((id) => id !== machineId) : [...prev, machineId]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const result = buildOrderFromDraft(
      {
        initialId: initialOrder?.id,
        orderCode,
        productName,
        productFamily,
        batchSize,
        unitsPerBatch,
        setupMinutes,
        runtimePerUnit,
        dueHour,
        priority,
        primaryMaterialId,
        materialQtyPerUnit,
        selectedMachines,
      },
      materials,
      machines
    );
    if (result.errors.length > 0 || !result.sanitized) {
      setFormErrors(result.errors);
      return;
    }
    onSave(result.sanitized, asRush);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1D2B]/55 p-4 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#F0DDE3] bg-white p-5 shadow-xl sm:p-6"
      >
        <div className="flex items-center justify-between border-b border-[#F6E9ED] pb-3">
          <h2 id="order-modal-title" className="font-editorial text-xl font-semibold text-[#1F1D2B]">
            {isEditing ? `Edit Order ${initialOrder.orderCode}` : 'Add / Inject Production Order'}
          </h2>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="rounded-lg p-1 text-[#574F63] hover:bg-[#FAF4F6] hover:text-[#1F1D2B]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ord-code" className="block text-xs font-semibold text-[#3B3345]">
                Order Code
              </label>
              <input
                ref={codeInputRef}
                id="ord-code"
                type="text"
                aria-invalid={orderCode.trim() === ''}
                value={orderCode}
                onChange={(e) => setOrderCode(e.target.value)}
                className="font-mono-data mt-1 w-full rounded-lg border border-[#E0CFD5] px-3 py-1.5 text-sm text-[#1F1D2B]"
              />
            </div>

            <div>
              <label htmlFor="ord-product" className="block text-xs font-semibold text-[#3B3345]">
                Product Name
              </label>
              <input
                id="ord-product"
                type="text"
                aria-invalid={productName.trim() === ''}
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E0CFD5] px-3 py-1.5 text-sm text-[#1F1D2B]"
              />
            </div>

            <div>
              <label htmlFor="ord-family" className="block text-xs font-semibold text-[#3B3345]">
                Product Family (for setup grouping)
              </label>
              <input
                id="ord-family"
                type="text"
                value={productFamily}
                onChange={(e) => setProductFamily(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E0CFD5] px-3 py-1.5 text-sm text-[#1F1D2B]"
              />
            </div>

            <div>
              <label htmlFor="ord-priority" className="block text-xs font-semibold text-[#3B3345]">
                Priority (1–5)
              </label>
              <select
                id="ord-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E0CFD5] bg-white px-3 py-1.5 text-sm text-[#1F1D2B]"
              >
                <option value="5">5 — Critical Rush</option>
                <option value="4">4 — High</option>
                <option value="3">3 — Standard</option>
                <option value="2">2 — Low</option>
                <option value="1">1 — Deferrable</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="ord-batches" className="block text-xs font-semibold text-[#3B3345]">
                Batch Size
              </label>
              <input
                id="ord-batches"
                type="number"
                min={1}
                max={500}
                step={1}
                value={batchSize}
                onChange={(e) => setBatchSize(e.target.value)}
                className="font-mono-data mt-1 w-full rounded-lg border border-[#E0CFD5] px-3 py-1.5 text-sm text-[#1F1D2B]"
              />
            </div>

            <div>
              <label htmlFor="ord-units" className="block text-xs font-semibold text-[#3B3345]">
                Units / Batch
              </label>
              <input
                id="ord-units"
                type="number"
                min={1}
                max={10000}
                step={1}
                value={unitsPerBatch}
                onChange={(e) => setUnitsPerBatch(e.target.value)}
                className="font-mono-data mt-1 w-full rounded-lg border border-[#E0CFD5] px-3 py-1.5 text-sm text-[#1F1D2B]"
              />
            </div>

            <div>
              <label htmlFor="ord-due" className="block text-xs font-semibold text-[#3B3345]">
                Due Hour (h)
              </label>
              <input
                id="ord-due"
                type="number"
                min={0.5}
                max={720}
                step={0.5}
                value={dueHour}
                onChange={(e) => setDueHour(e.target.value)}
                className="font-mono-data mt-1 w-full rounded-lg border border-[#E0CFD5] px-3 py-1.5 text-sm text-[#1F1D2B]"
              />
            </div>

            <div>
              <label htmlFor="ord-setup" className="block text-xs font-semibold text-[#3B3345]">
                Setup (min)
              </label>
              <input
                id="ord-setup"
                type="number"
                min={0}
                max={1440}
                step={5}
                value={setupMinutes}
                onChange={(e) => setSetupMinutes(e.target.value)}
                className="font-mono-data mt-1 w-full rounded-lg border border-[#E0CFD5] px-3 py-1.5 text-sm text-[#1F1D2B]"
              />
            </div>

            <div>
              <label htmlFor="ord-runtime" className="block text-xs font-semibold text-[#3B3345]">
                Run Min / Unit
              </label>
              <input
                id="ord-runtime"
                type="number"
                min={0.05}
                max={600}
                step={0.1}
                value={runtimePerUnit}
                onChange={(e) => setRuntimePerUnit(e.target.value)}
                className="font-mono-data mt-1 w-full rounded-lg border border-[#E0CFD5] px-3 py-1.5 text-sm text-[#1F1D2B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ord-mat" className="block text-xs font-semibold text-[#3B3345]">
                Primary Raw Material
              </label>
              <select
                id="ord-mat"
                value={primaryMaterialId}
                onChange={(e) => setPrimaryMaterialId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E0CFD5] bg-white px-3 py-1.5 text-sm text-[#1F1D2B]"
              >
                {materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.unit})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ord-mat-qty" className="block text-xs font-semibold text-[#3B3345]">
                Material Qty / Unit
              </label>
              <input
                id="ord-mat-qty"
                type="number"
                min={0}
                max={10000}
                step={0.1}
                value={materialQtyPerUnit}
                onChange={(e) => setMaterialQtyPerUnit(e.target.value)}
                className="font-mono-data mt-1 w-full rounded-lg border border-[#E0CFD5] px-3 py-1.5 text-sm text-[#1F1D2B]"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-[#3B3345]">
              Compatible Machine Lines (leave unselected to allow any line)
            </span>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {machines.map((m) => {
                const checked = selectedMachines.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={checked}
                    onClick={() => toggleMachine(m.id)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                      checked
                        ? 'border-[#C45B7B] bg-[#FDF2F5] text-[#7D2441]'
                        : 'border-[#E0CFD5] bg-white text-[#433C4D] hover:bg-[#FAF4F6]'
                    }`}
                  >
                    {m.name}
                  </button>
                );
              })}
            </div>
          </div>

          {!isEditing && (
            <label className="flex items-center gap-2 text-xs font-medium text-[#3B3345]">
              <input
                type="checkbox"
                checked={asRush}
                onChange={(e) => setAsRush(e.target.checked)}
                className="h-4 w-4 rounded border-[#E0CFD5] text-[#8F2D4D]"
              />
              Add as a What-If Rush Order (removable from simulator panel)
            </label>
          )}

          {formErrors.length > 0 && (
            <div role="alert" className="space-y-1 rounded-xl border border-[#F4C4D0] bg-[#FFF1F4] p-3 text-xs text-[#9F1239]">
              {formErrors.map((err) => (
                <div key={err} className="flex items-center gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{err}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-[#F6E9ED] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#E0CFD5] bg-white px-4 py-2 text-sm font-medium text-[#433C4D] hover:bg-[#FAF4F6]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#1F1D2B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#332F45]"
            >
              {isEditing ? 'Save Changes' : 'Add to Schedule'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
