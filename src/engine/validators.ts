import type {
  Machine,
  MachineDowntimeWindow,
  MaterialAdjustment,
  PlantDataset,
  ProductionOrder,
  RawMaterial,
  SchedulingHeuristic,
  ShiftDefinition,
  SimulationScenario,
  ValidationIssue,
  ValidationResult,
} from '../types/production';
import { DEFAULT_PLANT_DATASET, DEFAULT_SIMULATION_SCENARIO } from '../data/sampleDataset';
import { hasUnsafePrototypeKeys, MAX_STORAGE_BYTES, sanitizeSafeText } from '../utils/security';

const STORAGE_KEY = 'prod_conflict_resolver_v1';
const VALID_HEURISTICS: readonly SchedulingHeuristic[] = ['EDD', 'CR_SLACK', 'SETUP_MIN'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNumber(value: unknown): number {
  return typeof value === 'number' ? value : Number.NaN;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function splitIssues<T>(issues: ValidationIssue[], sanitized: T): ValidationResult<T> {
  return {
    valid: issues.every((i) => i.severity !== 'error'),
    errors: issues.filter((i) => i.severity === 'error'),
    warnings: issues.filter((i) => i.severity === 'warning'),
    sanitized,
  };
}

/**
 * Safely clamps a finite number into [min, max].
 * Falls back to `fallback` when the value is NaN, non-finite, or non-numeric.
 */
export function clampFiniteNumber(
  value: number,
  min: number,
  max: number,
  fallback: number,
  field: string,
  issues: ValidationIssue[]
): number {
  if (!Number.isFinite(value)) {
    issues.push({
      field,
      message: `${field} must be a valid number; defaulted to ${fallback}.`,
      severity: 'error',
    });
    return fallback;
  }
  if (value < min) {
    issues.push({
      field,
      message: `${field} (${value}) cannot be below ${min}; adjusted to ${min}.`,
      severity: 'error',
    });
    return min;
  }
  if (value > max) {
    issues.push({
      field,
      message: `${field} (${value}) exceeds maximum ${max}; capped at ${max}.`,
      severity: 'warning',
    });
    return max;
  }
  return value;
}

function sanitizeMaterialRequirements(
  rawRequirements: unknown,
  knownMaterialIds: Set<string>,
  prefix: string,
  issues: ValidationIssue[]
): ProductionOrder['materialRequirements'] {
  return asArray<ProductionOrder['materialRequirements'][number]>(rawRequirements)
    .filter((req) => isRecord(req))
    .filter((req) => {
      const matId = sanitizeSafeText(req.materialId, '', 64);
      if (!knownMaterialIds.has(matId)) {
        issues.push({
          field: `${prefix} materials`,
          message: `Unknown material "${matId || 'unspecified'}" removed.`,
          severity: 'warning',
        });
        return false;
      }
      return true;
    })
    .map((req) => ({
      materialId: sanitizeSafeText(req.materialId, '', 64),
      qtyPerUnit: clampFiniteNumber(
        asNumber(req.qtyPerUnit),
        0,
        10000,
        0,
        `${prefix} material qty/unit`,
        issues
      ),
    }))
    .filter((req) => req.qtyPerUnit > 0);
}

function sanitizeCompatibleMachines(
  rawMachineList: unknown,
  knownMachineIds: Set<string>,
  prefix: string,
  issues: ValidationIssue[]
): string[] | undefined {
  if (!Array.isArray(rawMachineList)) return undefined;

  const rawMachineIds = rawMachineList
    .filter((mId): mId is string => typeof mId === 'string')
    .map((mId) => sanitizeSafeText(mId, '', 64))
    .filter(Boolean);

  const validIds = rawMachineIds.filter((mId) => {
    if (!knownMachineIds.has(mId)) {
      issues.push({
        field: `${prefix} machines`,
        message: `Unknown machine "${mId}" ignored.`,
        severity: 'warning',
      });
      return false;
    }
    return true;
  });

  if (rawMachineIds.length > 0 && validIds.length === 0) {
    issues.push({
      field: `${prefix} machines`,
      message: 'No valid compatible machines selected; allowed across all plant lines.',
      severity: 'error',
    });
  }

  return validIds.length > 0 ? validIds : undefined;
}

export function validateOrder(
  order: ProductionOrder,
  knownMaterialIds: Set<string>,
  knownMachineIds: Set<string>
): ValidationResult<ProductionOrder> {
  const issues: ValidationIssue[] = [];
  const rawId = sanitizeSafeText(order.id, '', 64);
  const rawCode = sanitizeSafeText(order.orderCode, '', 48);
  const rawProduct = sanitizeSafeText(order.productName, '', 96);
  const prefix = `Order ${rawCode || rawId || 'New'}`;

  const id = rawId || `ORD-${Date.now()}`;
  const orderCode = rawCode || id;
  const productName = rawProduct || 'Unnamed Product';
  const productFamily = sanitizeSafeText(order.productFamily, productName, 64);

  if (!rawCode) {
    issues.push({ field: `${prefix} code`, message: 'Order code is required.', severity: 'error' });
  }
  if (!rawProduct) {
    issues.push({ field: `${prefix} product`, message: 'Product name is required.', severity: 'error' });
  }

  const batchSize = Math.round(
    clampFiniteNumber(asNumber(order.batchSize), 1, 500, 1, `${prefix} batch count`, issues)
  );
  const unitsPerBatch = Math.round(
    clampFiniteNumber(asNumber(order.unitsPerBatch), 1, 10000, 1, `${prefix} units/batch`, issues)
  );
  const setupMinutes = clampFiniteNumber(
    asNumber(order.setupMinutes),
    0,
    1440,
    0,
    `${prefix} setup min`,
    issues
  );
  const runtimeMinutesPerUnit = clampFiniteNumber(
    asNumber(order.runtimeMinutesPerUnit),
    0.05,
    600,
    1,
    `${prefix} runtime/unit`,
    issues
  );
  const dueHour = clampFiniteNumber(asNumber(order.dueHour), 0.5, 720, 8, `${prefix} due hour`, issues);
  const priority = Math.round(
    clampFiniteNumber(asNumber(order.priority), 1, 5, 3, `${prefix} priority`, issues)
  ) as 1 | 2 | 3 | 4 | 5;

  return splitIssues(issues, {
    id,
    orderCode,
    productName,
    productFamily,
    batchSize,
    unitsPerBatch,
    setupMinutes,
    runtimeMinutesPerUnit,
    dueHour,
    priority,
    materialRequirements: sanitizeMaterialRequirements(
      order.materialRequirements,
      knownMaterialIds,
      prefix,
      issues
    ),
    compatibleMachineIds: sanitizeCompatibleMachines(
      order.compatibleMachineIds,
      knownMachineIds,
      prefix,
      issues
    ),
  });
}

export function validateMachine(machine: Machine): ValidationResult<Machine> {
  const issues: ValidationIssue[] = [];
  const rawName = sanitizeSafeText(machine.name, '', 80);
  const rawId = sanitizeSafeText(machine.id, '', 64);
  const prefix = `Machine ${rawName || rawId || 'Line'}`;

  return splitIssues(issues, {
    id: rawId || `M-${Date.now()}`,
    name: rawName || 'Unnamed Line',
    capacityFactor: clampFiniteNumber(
      asNumber(machine.capacityFactor),
      0.1,
      5.0,
      1.0,
      `${prefix} capacity`,
      issues
    ),
    shiftHours: clampFiniteNumber(asNumber(machine.shiftHours), 1, 24, 8, `${prefix} shift hours`, issues),
    maxOvertimeHours: clampFiniteNumber(
      asNumber(machine.maxOvertimeHours),
      0,
      12,
      0,
      `${prefix} max overtime`,
      issues
    ),
    initialAvailableHour: clampFiniteNumber(
      asNumber(machine.initialAvailableHour),
      0,
      720,
      0,
      `${prefix} start hour`,
      issues
    ),
  });
}

export function validateMaterial(material: RawMaterial): ValidationResult<RawMaterial> {
  const issues: ValidationIssue[] = [];
  const rawName = sanitizeSafeText(material.name, '', 80);
  const rawId = sanitizeSafeText(material.id, '', 64);
  const prefix = `Material ${rawName || rawId || 'Item'}`;

  return splitIssues(issues, {
    id: rawId || `MAT-${Date.now()}`,
    name: rawName || 'Unnamed Material',
    unit: sanitizeSafeText(material.unit, 'units', 24),
    availableQty: clampFiniteNumber(
      asNumber(material.availableQty),
      0,
      1_000_000,
      0,
      `${prefix} available qty`,
      issues
    ),
    reorderThreshold: clampFiniteNumber(
      asNumber(material.reorderThreshold),
      0,
      1_000_000,
      0,
      `${prefix} reorder threshold`,
      issues
    ),
    restockQty: clampFiniteNumber(
      asNumber(material.restockQty),
      0,
      1_000_000,
      0,
      `${prefix} restock qty`,
      issues
    ),
    restockEtaHour: clampFiniteNumber(
      asNumber(material.restockEtaHour),
      0,
      720,
      0,
      `${prefix} restock ETA`,
      issues
    ),
  });
}

export function validateShifts(shifts: ShiftDefinition[]): ValidationResult<ShiftDefinition[]> {
  const issues: ValidationIssue[] = [];
  const safeShifts = asArray<ShiftDefinition>(shifts).filter((s) => isRecord(s));

  if (safeShifts.length === 0) {
    issues.push({
      field: 'Shifts',
      message: 'At least one shift window is required; restored default shift calendar.',
      severity: 'error',
    });
    return splitIssues(issues, DEFAULT_PLANT_DATASET.shifts);
  }

  const sorted = safeShifts
    .map((s, idx) => ({
      shiftIndex: Math.max(1, Math.round(Number.isFinite(s.shiftIndex) ? s.shiftIndex : idx + 1)),
      name: sanitizeSafeText(s.name, `Shift ${idx + 1}`, 64),
      windowStartHour: clampFiniteNumber(
        asNumber(s.windowStartHour),
        0,
        720,
        idx * 8,
        `Shift ${idx + 1} start`,
        issues
      ),
      regularHours: clampFiniteNumber(
        asNumber(s.regularHours),
        1,
        24,
        8,
        `Shift ${idx + 1} regular hours`,
        issues
      ),
      maxOvertimeHours: clampFiniteNumber(
        asNumber(s.maxOvertimeHours),
        0,
        12,
        0,
        `Shift ${idx + 1} overtime cap`,
        issues
      ),
    }))
    .sort((a, b) => a.windowStartHour - b.windowStartHour);

  for (let i = 1; i < sorted.length; i++) {
    const prevEnd = sorted[i - 1].windowStartHour + sorted[i - 1].regularHours;
    if (sorted[i].windowStartHour < prevEnd) {
      issues.push({
        field: `${sorted[i].name} start`,
        message: `${sorted[i].name} overlapped ${sorted[i - 1].name}; shifted start to ${prevEnd}h.`,
        severity: 'warning',
      });
      sorted[i] = { ...sorted[i], windowStartHour: prevEnd };
    }
  }

  return splitIssues(issues, sorted);
}

function collectUniqueValidated<T extends { id: string }>(
  items: unknown,
  validator: (item: T) => ValidationResult<T>,
  issues: ValidationIssue[]
): { list: T[]; seenIds: Set<string> } {
  const list: T[] = [];
  const seenIds = new Set<string>();
  for (const item of asArray<T>(items)) {
    if (!isRecord(item)) continue;
    const res = validator(item as T);
    issues.push(...res.errors, ...res.warnings);
    if (!seenIds.has(res.sanitized.id)) {
      seenIds.add(res.sanitized.id);
      list.push(res.sanitized);
    }
  }
  return { list, seenIds };
}

export function validatePlantDataset(dataset: PlantDataset): ValidationResult<PlantDataset> {
  const allIssues: ValidationIssue[] = [];

  const { list: materials, seenIds: seenMaterialIds } = collectUniqueValidated<RawMaterial>(
    dataset.materials,
    validateMaterial,
    allIssues
  );
  const { list: machines, seenIds: seenMachineIds } = collectUniqueValidated<Machine>(
    dataset.machines,
    validateMachine,
    allIssues
  );

  if (machines.length === 0) {
    allIssues.push({
      field: 'Machines',
      message: 'At least one machine line is required.',
      severity: 'error',
    });
  }

  const shiftResult = validateShifts(dataset.shifts);
  allIssues.push(...shiftResult.errors, ...shiftResult.warnings);

  const { list: orders } = collectUniqueValidated<ProductionOrder>(
    dataset.orders,
    (ord) => validateOrder(ord, seenMaterialIds, seenMachineIds),
    allIssues
  );

  return splitIssues(allIssues, {
    plantName: sanitizeSafeText(dataset.plantName, 'Production Plant', 96),
    orders,
    machines,
    materials,
    shifts: shiftResult.sanitized,
  });
}

export function validateScenario(
  scenario: SimulationScenario,
  dataset: PlantDataset
): ValidationResult<SimulationScenario> {
  const issues: ValidationIssue[] = [];
  const machineIds = new Set(dataset.machines.map((m) => m.id));
  const materialIds = new Set(dataset.materials.map((m) => m.id));
  const existingOrderIds = new Set(dataset.orders.map((o) => o.id));

  const heuristic: SchedulingHeuristic = VALID_HEURISTICS.includes(scenario.heuristic)
    ? scenario.heuristic
    : 'EDD';

  const shiftHoursOverride =
    scenario.shiftHoursOverride === null || scenario.shiftHoursOverride === undefined
      ? null
      : clampFiniteNumber(asNumber(scenario.shiftHoursOverride), 1, 24, 8, 'Shift hours override', issues);

  const maxOvertimeHoursOverride =
    scenario.maxOvertimeHoursOverride === null || scenario.maxOvertimeHoursOverride === undefined
      ? null
      : clampFiniteNumber(
          asNumber(scenario.maxOvertimeHoursOverride),
          0,
          12,
          2,
          'Overtime cap override',
          issues
        );

  const machineDowntimes: MachineDowntimeWindow[] = [];
  for (const dt of asArray<MachineDowntimeWindow>(scenario.machineDowntimes)) {
    if (!isRecord(dt)) continue;
    const targetMachineId = sanitizeSafeText(dt.machineId, '', 64);
    if (!machineIds.has(targetMachineId)) continue;
    const startHour = clampFiniteNumber(asNumber(dt.startHour), 0, 720, 0, 'Downtime start hour', issues);
    const rawEnd = asNumber(dt.endHour);
    if (!Number.isFinite(rawEnd) || rawEnd <= startHour) {
      issues.push({
        field: 'Downtime window',
        message: `Downtime end (${rawEnd}h) must be after start (${startHour}h); extended by 1h.`,
        severity: 'error',
      });
    }
    const endHour = clampFiniteNumber(
      rawEnd,
      startHour + 0.5,
      720,
      startHour + 1,
      'Downtime end hour',
      issues
    );
    machineDowntimes.push({
      id: sanitizeSafeText(dt.id, `DT-${machineDowntimes.length + 1}`, 64),
      machineId: targetMachineId,
      startHour,
      endHour: Math.max(startHour + 0.5, endHour),
      reason: sanitizeSafeText(dt.reason, 'Unplanned Maintenance', 100),
    });
  }

  const materialAdjustments: MaterialAdjustment[] = [];
  for (const adj of asArray<MaterialAdjustment>(scenario.materialAdjustments)) {
    if (!isRecord(adj)) continue;
    const targetMaterialId = sanitizeSafeText(adj.materialId, '', 64);
    if (!materialIds.has(targetMaterialId)) continue;
    materialAdjustments.push({
      materialId: targetMaterialId,
      delayHours: clampFiniteNumber(asNumber(adj.delayHours), -48, 240, 0, 'Restock ETA delta', issues),
      availableQtyMultiplier: clampFiniteNumber(
        asNumber(adj.availableQtyMultiplier),
        0,
        5,
        1,
        'Stock availability multiplier',
        issues
      ),
    });
  }

  const injectedUrgentOrders: ProductionOrder[] = [];
  for (const ord of asArray<ProductionOrder>(scenario.injectedUrgentOrders)) {
    if (!isRecord(ord)) continue;
    const res = validateOrder(ord, materialIds, machineIds);
    issues.push(...res.errors, ...res.warnings);
    if (!existingOrderIds.has(res.sanitized.id)) {
      existingOrderIds.add(res.sanitized.id);
      injectedUrgentOrders.push(res.sanitized);
    }
  }

  return splitIssues(issues, {
    heuristic,
    shiftHoursOverride,
    maxOvertimeHoursOverride,
    machineDowntimes,
    materialAdjustments,
    injectedUrgentOrders,
  });
}

export interface PersistedWorkspaceState {
  dataset: PlantDataset;
  scenario: SimulationScenario;
}

const DEFAULT_WORKSPACE: PersistedWorkspaceState = {
  dataset: DEFAULT_PLANT_DATASET,
  scenario: DEFAULT_SIMULATION_SCENARIO,
};

/**
 * Loads persisted plant and scenario state from localStorage with strict schema verification,
 * prototype-pollution guards, payload size caps, and safe fallback to the default plant dataset.
 */
export function loadScenarioFromStorage(): PersistedWorkspaceState {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_WORKSPACE;
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw || raw.length > MAX_STORAGE_BYTES) {
      return DEFAULT_WORKSPACE;
    }
    const parsed: unknown = JSON.parse(raw);
    if (
      !isRecord(parsed) ||
      hasUnsafePrototypeKeys(parsed) ||
      !isRecord(parsed.dataset) ||
      !isRecord(parsed.scenario)
    ) {
      return DEFAULT_WORKSPACE;
    }

    const rawDataset = parsed.dataset;
    if (
      !Array.isArray(rawDataset.orders) ||
      !Array.isArray(rawDataset.machines) ||
      rawDataset.machines.length === 0 ||
      !Array.isArray(rawDataset.materials) ||
      !Array.isArray(rawDataset.shifts)
    ) {
      return DEFAULT_WORKSPACE;
    }

    const cleanDataset = validatePlantDataset(rawDataset as unknown as PlantDataset).sanitized;
    if (cleanDataset.machines.length === 0) {
      return DEFAULT_WORKSPACE;
    }
    const cleanScenario = validateScenario(
      parsed.scenario as unknown as SimulationScenario,
      cleanDataset
    ).sanitized;
    return { dataset: cleanDataset, scenario: cleanScenario };
  } catch {
    return DEFAULT_WORKSPACE;
  }
}

export function saveScenarioToStorage(state: PersistedWorkspaceState): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const serialized = JSON.stringify(state);
    if (serialized.length > MAX_STORAGE_BYTES) return false;
    window.localStorage.setItem(STORAGE_KEY, serialized);
    return true;
  } catch {
    return false;
  }
}

export function resetScenarioStorage(): PersistedWorkspaceState {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Safe no-op in restricted browser contexts
  }
  return DEFAULT_WORKSPACE;
}
