export type SchedulingHeuristic = 'EDD' | 'CR_SLACK' | 'SETUP_MIN';

export type OrderStatus = 'ON_TIME' | 'LATE' | 'BLOCKED_MATERIAL' | 'CAPACITY_OVERFLOW';

export type ConflictType =
  | 'DUE_DATE_SLIP'
  | 'MATERIAL_SHORTAGE'
  | 'MATERIAL_RESTOCK_WAIT'
  | 'OVERTIME_REQUIRED'
  | 'SHIFT_CAPACITY_EXCEEDED'
  | 'DOWNTIME_DELAY';

export type SuggestionActionType =
  | 'SPLIT_BATCH'
  | 'ALLOW_OVERTIME'
  | 'ADJUST_SEQUENCE'
  | 'REROUTE_MACHINE'
  | 'EXPEDITE_MATERIAL';

export interface MaterialRequirement {
  materialId: string;
  qtyPerUnit: number;
}

export interface ProductionOrder {
  id: string;
  orderCode: string;
  productName: string;
  productFamily: string;
  batchSize: number;
  unitsPerBatch: number;
  setupMinutes: number;
  runtimeMinutesPerUnit: number;
  dueHour: number;
  /** 1 = lowest priority, 5 = critical priority */
  priority: 1 | 2 | 3 | 4 | 5;
  materialRequirements: MaterialRequirement[];
  /** Optional restriction; empty/undefined means any machine can run this order */
  compatibleMachineIds?: string[];
}

export interface Machine {
  id: string;
  name: string;
  /** Effective speed multiplier (1.0 = nominal, 1.2 = 20% faster, 0.8 = 20% slower) */
  capacityFactor: number;
  /** Regular hours available per shift on this machine */
  shiftHours: number;
  /** Permissible overtime cap per shift on this machine */
  maxOvertimeHours: number;
  /** Hour offset from simulation start (t = 0) when machine is first available */
  initialAvailableHour: number;
}

export interface RawMaterial {
  id: string;
  name: string;
  unit: string;
  availableQty: number;
  reorderThreshold: number;
  restockQty: number;
  restockEtaHour: number;
}

export interface ShiftDefinition {
  shiftIndex: number;
  name: string;
  /** Window start in hours from t = 0 */
  windowStartHour: number;
  /** Nominal regular shift duration in hours */
  regularHours: number;
  /** Plant-level permissible overtime cap at the end of this shift */
  maxOvertimeHours: number;
}

export interface PlantDataset {
  plantName: string;
  orders: ProductionOrder[];
  machines: Machine[];
  materials: RawMaterial[];
  shifts: ShiftDefinition[];
}

export interface MachineDowntimeWindow {
  id: string;
  machineId: string;
  startHour: number;
  endHour: number;
  reason: string;
}

export interface MaterialAdjustment {
  materialId: string;
  /** Positive delays restock ETA; negative expedites (clamped >= 0) */
  delayHours: number;
  /** Multiplier on initial availableQty (e.g., 0.5 simulates a 50% stock shortage) */
  availableQtyMultiplier: number;
}

export interface SimulationScenario {
  heuristic: SchedulingHeuristic;
  /** Optional override for regular hours per shift across the plant */
  shiftHoursOverride: number | null;
  /** Optional override for max overtime hours per shift across the plant */
  maxOvertimeHoursOverride: number | null;
  machineDowntimes: MachineDowntimeWindow[];
  materialAdjustments: MaterialAdjustment[];
  injectedUrgentOrders: ProductionOrder[];
}

export interface ValidationIssue {
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface ValidationResult<T> {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  sanitized: T;
}

export interface TimelineSegment {
  orderId: string;
  orderCode: string;
  productName: string;
  machineId: string;
  shiftIndex: number;
  startHour: number;
  endHour: number;
  isOvertime: boolean;
}

export interface ScheduledOrderResult {
  order: ProductionOrder;
  assignedMachineId: string | null;
  assignedMachineName: string | null;
  status: OrderStatus;
  startHour: number | null;
  endHour: number | null;
  effectiveSetupMinutes: number;
  setupHours: number;
  runtimeHours: number;
  regularHoursUsed: number;
  overtimeHoursUsed: number;
  downtimeInterruptionHours: number;
  slackHours: number | null;
  latenessHours: number;
  materialWaitHours: number;
  shortfallQty: number;
  conflicts: ConflictType[];
  cascadeExplanation: string;
  segments: TimelineSegment[];
}

export interface MachineUtilizationMetric {
  machineId: string;
  machineName: string;
  busyHours: number;
  regularHoursUsed: number;
  overtimeHoursUsed: number;
  downtimeHours: number;
  availableCalendarHours: number;
  utilizationPct: number;
  day1PeakLoadPct: number;
  queuePressureHours: number;
  assignedOrderCount: number;
  lateOrderCount: number;
  isBottleneck: boolean;
}

export interface MaterialLedgerSummary {
  materialId: string;
  name: string;
  unit: string;
  initialAvailableQty: number;
  restockQty: number;
  effectiveRestockEtaHour: number;
  totalRequiredQty: number;
  totalConsumedQty: number;
  remainingQtyAfterHorizon: number;
  reorderThreshold: number;
  belowReorderThreshold: boolean;
  shortageQty: number;
  delayedOrderCodes: string[];
  isBottleneck: boolean;
}

export interface ResolutionSuggestion {
  id: string;
  actionType: SuggestionActionType;
  severity: 'high' | 'medium' | 'low';
  title: string;
  description: string;
  targetOrderId?: string;
  targetMachineId?: string;
  targetMaterialId?: string;
  suggestedHeuristic?: SchedulingHeuristic;
  estimatedHoursSaved: number;
}

export interface ScheduleSummaryMetrics {
  totalOrders: number;
  scheduledOrders: number;
  onTimeOrders: number;
  lateOrders: number;
  blockedOrders: number;
  onTimeRatePct: number;
  makespanHours: number;
  totalSetupHours: number;
  totalOvertimeHours: number;
  totalLatenessHours: number;
}

export interface ScheduleSimulationResult {
  heuristic: SchedulingHeuristic;
  validationIssues: ValidationIssue[];
  scheduledOrders: ScheduledOrderResult[];
  timelineSegments: TimelineSegment[];
  machineMetrics: MachineUtilizationMetric[];
  materialSummaries: MaterialLedgerSummary[];
  bottleneckMachineId: string | null;
  bottleneckMaterialId: string | null;
  suggestions: ResolutionSuggestion[];
  summary: ScheduleSummaryMetrics;
}
