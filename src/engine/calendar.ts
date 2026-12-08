import type {
  Machine,
  MachineDowntimeWindow,
  ProductionOrder,
  ShiftDefinition,
  TimelineSegment,
} from '../types/production';

export const EPS = 1e-6;

export interface WorkingSegment {
  startHour: number;
  endHour: number;
  shiftIndex: number;
  isOvertime: boolean;
}

export interface SegmentAllocation {
  startHour: number;
  endHour: number;
  regularHoursUsed: number;
  overtimeHoursUsed: number;
  downtimeInterruptionHours: number;
  exceededHorizon: boolean;
  segments: TimelineSegment[];
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Subtracts blocked downtime intervals [start, end) from ordered working segments.
 */
export function subtractBlockedIntervals(
  segments: WorkingSegment[],
  blocked: Array<{ startHour: number; endHour: number }>
): WorkingSegment[] {
  if (blocked.length === 0) return segments;

  const sortedBlocked = [...blocked].sort((a, b) => a.startHour - b.startHour);
  let current = [...segments];

  for (const blk of sortedBlocked) {
    const next: WorkingSegment[] = [];
    for (const seg of current) {
      if (blk.endHour <= seg.startHour + EPS || blk.startHour >= seg.endHour - EPS) {
        next.push(seg);
        continue;
      }
      if (blk.startHour > seg.startHour + EPS) {
        next.push({ ...seg, endHour: blk.startHour });
      }
      if (blk.endHour < seg.endHour - EPS) {
        next.push({ ...seg, startHour: blk.endHour });
      }
    }
    current = next;
  }

  return current.filter((seg) => seg.endHour - seg.startHour > EPS);
}

/**
 * Builds effective regular and overtime working segments for a single machine line.
 */
export function buildMachineWorkingSegments(
  machine: Machine,
  shifts: ShiftDefinition[],
  downtimes: MachineDowntimeWindow[],
  shiftHoursOverride: number | null,
  maxOvertimeHoursOverride: number | null
): { segments: WorkingSegment[]; downtimeHours: number; totalCalendarHours: number } {
  const rawSegments: WorkingSegment[] = [];

  for (let i = 0; i < shifts.length; i++) {
    const shift = shifts[i];
    const nextShiftStart = i + 1 < shifts.length ? shifts[i + 1].windowStartHour : Number.POSITIVE_INFINITY;

    const baseRegular = shiftHoursOverride ?? Math.min(shift.regularHours, machine.shiftHours);
    const maxSlotBeforeNextShift = Math.max(0, nextShiftStart - shift.windowStartHour);
    const regularHours = Math.min(baseRegular, maxSlotBeforeNextShift);

    const baseOvertime = maxOvertimeHoursOverride ?? Math.min(shift.maxOvertimeHours, machine.maxOvertimeHours);
    const remainingSlotForOvertime = Math.max(0, maxSlotBeforeNextShift - regularHours);
    const overtimeHours = Math.min(baseOvertime, remainingSlotForOvertime);

    if (regularHours > EPS) {
      rawSegments.push({
        startHour: shift.windowStartHour,
        endHour: shift.windowStartHour + regularHours,
        shiftIndex: shift.shiftIndex,
        isOvertime: false,
      });
    }

    if (overtimeHours > EPS) {
      rawSegments.push({
        startHour: shift.windowStartHour + regularHours,
        endHour: shift.windowStartHour + regularHours + overtimeHours,
        shiftIndex: shift.shiftIndex,
        isOvertime: true,
      });
    }
  }

  const machineDowntimes = downtimes.filter((d) => d.machineId === machine.id);
  const filteredSegments = subtractBlockedIntervals(rawSegments, machineDowntimes);

  const rawHours = rawSegments.reduce((acc, s) => acc + (s.endHour - s.startHour), 0);
  const availableHours = filteredSegments.reduce((acc, s) => acc + (s.endHour - s.startHour), 0);

  return {
    segments: filteredSegments,
    downtimeHours: Math.max(0, round2(rawHours - availableHours)),
    totalCalendarHours: round2(availableHours),
  };
}

export function findNextWorkingHour(segments: WorkingSegment[], cursorHour: number): number | null {
  for (const seg of segments) {
    if (seg.endHour > cursorHour + EPS) {
      return Math.max(cursorHour, seg.startHour);
    }
  }
  return null;
}

/**
 * Allocates durationHours across valid shift/overtime segments starting at or after earliestStartHour.
 */
export function allocateWorkingSegments(
  order: ProductionOrder,
  machineId: string,
  segments: WorkingSegment[],
  earliestStartHour: number,
  durationHours: number
): SegmentAllocation {
  let remaining = durationHours;
  let actualStart: number | null = null;
  let cursor = earliestStartHour;
  let regularHoursUsed = 0;
  let overtimeHoursUsed = 0;
  let lastEnd = earliestStartHour;
  const allocated: TimelineSegment[] = [];

  for (const seg of segments) {
    if (remaining <= EPS) break;
    if (seg.endHour <= cursor + EPS) continue;

    const segStart = Math.max(cursor, seg.startHour);
    if (actualStart === null) {
      actualStart = segStart;
    }

    const availableInSeg = seg.endHour - segStart;
    const consume = Math.min(remaining, availableInSeg);
    const segEnd = segStart + consume;

    allocated.push({
      orderId: order.id,
      orderCode: order.orderCode,
      productName: order.productName,
      machineId,
      shiftIndex: seg.shiftIndex,
      startHour: round2(segStart),
      endHour: round2(segEnd),
      isOvertime: seg.isOvertime,
    });

    if (seg.isOvertime) {
      overtimeHoursUsed += consume;
    } else {
      regularHoursUsed += consume;
    }

    remaining -= consume;
    cursor = segEnd;
    lastEnd = segEnd;
  }

  const exceededHorizon = remaining > EPS;
  const resolvedStart = actualStart ?? earliestStartHour;
  const endHour = exceededHorizon ? lastEnd + remaining : lastEnd;
  const totalSpan = Math.max(0, endHour - resolvedStart);

  return {
    startHour: round2(resolvedStart),
    endHour: round2(endHour),
    regularHoursUsed: round2(regularHoursUsed),
    overtimeHoursUsed: round2(overtimeHoursUsed),
    downtimeInterruptionHours: round2(Math.max(0, totalSpan - durationHours)),
    exceededHorizon,
    segments: allocated,
  };
}
