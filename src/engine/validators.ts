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

const STORAGE_KEY = 'prod_conflict_resolver_v1';
const VALID_HEURISTICS: readonly SchedulingHeuristic[] = ['EDD', 'CR_SLACK', 'SETUP_MIN'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function asNumber(value: unknown): number {
  return typeof value === 'number' ? value : Number.NaN;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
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

export function validateOrder(
  order: ProductionOrder,
  knownMaterialIds: Set<string>,
  knownMachineIds: Set<string>
): ValidationResult<ProductionOrder> {
  const issues: ValidationIssue[] = [];
  const rawId = asString(order.id);
  const rawCode = asString(order.orderCode);
  const rawProduct = asString(order.productName);
  const rawFamily = asString(order.productFamily);
  const prefix = `Order ${rawCode || rawId || 'New'}`;

  const id = rawId || `ORD-${Date.now()}`;
  const orderCode = rawCode || id;
  const productName = rawProduct || 'Unnamed Product';
  const productFamily = rawFamily || productName;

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
  const rawPriority = Math.round(
    clampFiniteNumber(asNumber(order.priority), 1, 5, 3, `${prefix} priority`, issues)
  );
  const priority = rawPriority as 1 | 2 | 3 | 4 | 5;

  const validMaterials = asArray<ProductionOrder['materialRequirements'][number]>(order.materialRequirements)
    .filter((req) => isRecord(req))
    .filter((req) => {
      const matId = asString(req.materialId);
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
      materialId: asString(req.materialId),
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

  const rawMachineIds = Array.isArray(order.compatibleMachineIds)
    ? order.compatibleMachineIds.filter((mId): mId is string => typeof mId === 'string')
    : undefined;

  const compatibleMachineIds = rawMachineIds
    ? rawMachineIds.filter((mId) => {
        if (!knownMachineIds.has(mId)) {
          issues.push({
            field: `${prefix} machines`,
            message: `Unknown machine "${mId}" ignored.`,
            severity: 'warning',
          });
          return false;
        }
        return true;
      })
    : undefined;

  if (rawMachineIds && rawMachineIds.length > 0 && compatibleMachineIds?.length === 0) {
    issues.push({
      field: `${prefix} machines`,
      message: 'No valid compatible machines selected; allowed across all plant lines.',
      severity: 'error',
    });
  }

  return {
    valid: issues.every((i) => i.severity !== 'error'),
    errors: issues.filter((i) => i.severity === 'error'),
    warnings: issues.filter((i) => i.severity === 'warning'),
    sanitized: {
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
      materialRequirements: validMaterials,
      compatibleMachineIds:
        compatibleMachineIds && compatibleMachineIds.length > 0 ? compatibleMachineIds : undefined,
    },
  };
}

export function validateMachine(machine: Machine): ValidationResult<Machine> {
  const issues: ValidationIssue[] = [];
  const rawName = asString(machine.name);
  const rawId = asString(machine.id);
  const prefix = `Machine ${rawName || rawId || 'Line'}`;

  const sanitized: Machine = {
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
  };

  return {
    valid: issues.every((i) => i.severity !== 'error'),
    errors: issues.filter((i) => i.severity === 'error'),
    warnings: issues.filter((i) => i.severity === 'warning'),
    sanitized,
  };
}

export function validateMaterial(material: RawMaterial): ValidationResult<RawMaterial> {
  const issues: ValidationIssue[] = [];
  const rawName = asString(material.name);
  const rawId = asString(material.id);
  const prefix = `Material ${rawName || rawId || 'Item'}`;

  const sanitized: RawMaterial = {
    id: rawId || `MAT-${Date.now()}`,
    name: rawName || 'Unnamed Material',
    unit: asString(material.unit) || 'units',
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
  };

  return {
    valid: issues.every((i) => i.severity !== 'error'),
    errors: issues.filter((i) => i.severity === 'error'),
    warnings: issues.filter((i) => i.severity === 'warning'),
    sanitized,
  };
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
    return {
      valid: false,
      errors: issues,
      warnings: [],
      sanitized: DEFAULT_PLANT_DATASET.shifts,
    };
  }

  const sorted = safeShifts
    .map((s, idx) => ({
      shiftIndex: Math.max(1, Math.round(Number.isFinite(s.shiftIndex) ? s.shiftIndex : idx + 1)),
      name: asString(s.name) || `Shift ${idx + 1}`,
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

  return {
    valid: issues.every((i) => i.severity !== 'error'),
    errors: issues.filter((i) => i.severity === 'error'),
    warnings: issues.filter((i) => i.severity === 'warning'),
    sanitized: sorted,
  };
}

export function validatePlantDataset(dataset: PlantDataset): ValidationResult<PlantDataset> {
  const allIssues: ValidationIssue[] = [];

  const materials: RawMaterial[] = [];
  const seenMaterialIds = new Set<string>();
  for (const mat of asArray<RawMaterial>(dataset.materials)) {
    if (!isRecord(mat)) continue;
    const res = validateMaterial(mat);
    allIssues.push(...res.errors, ...res.warnings);
    if (!seenMaterialIds.has(res.sanitized.id)) {
      seenMaterialIds.add(res.sanitized.id);
      materials.push(res.sanitized);
    }
  }

  const machines: Machine[] = [];
  const seenMachineIds = new Set<string>();
  for (const mac of asArray<Machine>(dataset.machines)) {
    if (!isRecord(mac)) continue;
    const res = validateMachine(mac);
    allIssues.push(...res.errors, ...res.warnings);
    if (!seenMachineIds.has(res.sanitized.id)) {
      seenMachineIds.add(res.sanitized.id);
      machines.push(res.sanitized);
    }
  }

  if (machines.length === 0) {
    allIssues.push({
      field: 'Machines',
      message: 'At least one machine line is required.',
      severity: 'error',
    });
  }

  const shiftResult = validateShifts(dataset.shifts);
  allIssues.push(...shiftResult.errors, ...shiftResult.warnings);

  const orders: ProductionOrder[] = [];
  const seenOrderIds = new Set<string>();
  for (const ord of asArray<ProductionOrder>(dataset.orders)) {
    if (!isRecord(ord)) continue;
    const res = validateOrder(ord, seenMaterialIds, seenMachineIds);
    allIssues.push(...res.errors, ...res.warnings);
    if (!seenOrderIds.has(res.sanitized.id)) {
      seenOrderIds.add(res.sanitized.id);
      orders.push(res.sanitized);
    }
  }

  return {
    valid: allIssues.every((i) => i.severity !== 'error'),
    errors: allIssues.filter((i) => i.severity === 'error'),
    warnings: allIssues.filter((i) => i.severity === 'warning'),
    sanitized: {
      plantName: asString(dataset.plantName) || 'Production Plant',
      orders,
      machines,
      materials,
      shifts: shiftResult.sanitized,
    },
  };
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
    const targetMachineId = asString(dt.machineId);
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
      id: asString(dt.id) || `DT-${machineDowntimes.length + 1}`,
      machineId: targetMachineId,
      startHour,
      endHour: Math.max(startHour + 0.5, endHour),
      reason: asString(dt.reason) || 'Unplanned Maintenance',
    });
  }

  const materialAdjustments: MaterialAdjustment[] = [];
  for (const adj of asArray<MaterialAdjustment>(scenario.materialAdjustments)) {
    if (!isRecord(adj)) continue;
    const targetMaterialId = asString(adj.materialId);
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

  return {
    valid: issues.every((i) => i.severity !== 'error'),
    errors: issues.filter((i) => i.severity === 'error'),
    warnings: issues.filter((i) => i.severity === 'warning'),
    sanitized: {
      heuristic,
      shiftHoursOverride,
      maxOvertimeHoursOverride,
      machineDowntimes,
      materialAdjustments,
      injectedUrgentOrders,
    },
  };
}

export interface PersistedWorkspaceState {
  dataset: PlantDataset;
  scenario: SimulationScenario;
}

/**
 * Loads persisted plant and scenario state from localStorage with strict schema verification
 * and safe fallback to the default plant dataset if missing or corrupted.
 */
export function loadScenarioFromStorage(): PersistedWorkspaceState {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { dataset: DEFAULT_PLANT_DATASET, scenario: DEFAULT_SIMULATION_SCENARIO };
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { dataset: DEFAULT_PLANT_DATASET, scenario: DEFAULT_SIMULATION_SCENARIO };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !isRecord(parsed.dataset) || !isRecord(parsed.scenario)) {
      return { dataset: DEFAULT_PLANT_DATASET, scenario: DEFAULT_SIMULATION_SCENARIO };
    }

    const rawDataset = parsed.dataset;
    if (
      !Array.isArray(rawDataset.orders) ||
      !Array.isArray(rawDataset.machines) ||
      rawDataset.machines.length === 0 ||
      !Array.isArray(rawDataset.materials) ||
      !Array.isArray(rawDataset.shifts)
    ) {
      return { dataset: DEFAULT_PLANT_DATASET, scenario: DEFAULT_SIMULATION_SCENARIO };
    }

    const cleanDataset = validatePlantDataset(rawDataset as unknown as PlantDataset).sanitized;
    if (cleanDataset.machines.length === 0) {
      return { dataset: DEFAULT_PLANT_DATASET, scenario: DEFAULT_SIMULATION_SCENARIO };
    }
    const cleanScenario = validateScenario(
      parsed.scenario as unknown as SimulationScenario,
      cleanDataset
    ).sanitized;
    return { dataset: cleanDataset, scenario: cleanScenario };
  } catch {
    return { dataset: DEFAULT_PLANT_DATASET, scenario: DEFAULT_SIMULATION_SCENARIO };
  }
}

export function saveScenarioToStorage(state: PersistedWorkspaceState): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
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
  return { dataset: DEFAULT_PLANT_DATASET, scenario: DEFAULT_SIMULATION_SCENARIO };
}
