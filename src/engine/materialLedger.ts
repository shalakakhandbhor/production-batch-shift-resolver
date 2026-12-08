import type {
  MaterialAdjustment,
  MaterialLedgerSummary,
  ProductionOrder,
  RawMaterial,
} from '../types/production';
import { EPS, round2 } from './calendar';

export interface MaterialRuntimeState {
  spec: RawMaterial;
  initialAvailableQty: number;
  restockQty: number;
  effectiveRestockEtaHour: number;
  remainingBeforeRestock: number;
  totalRemaining: number;
  totalRequiredQty: number;
  totalConsumedQty: number;
  delayedOrderCodes: Set<string>;
  shortageQty: number;
}

export function getOrderMaterialNeeds(order: ProductionOrder): Map<string, number> {
  const totalUnits = order.batchSize * order.unitsPerBatch;
  const needs = new Map<string, number>();
  for (const req of order.materialRequirements) {
    const qty = totalUnits * req.qtyPerUnit;
    if (qty > 0) {
      needs.set(req.materialId, (needs.get(req.materialId) ?? 0) + qty);
    }
  }
  return needs;
}

export function initializeMaterialLedger(
  materials: RawMaterial[],
  adjustments: MaterialAdjustment[],
  orders: ProductionOrder[]
): Map<string, MaterialRuntimeState> {
  const ledger = new Map<string, MaterialRuntimeState>();
  const adjustmentByMaterial = new Map(adjustments.map((a) => [a.materialId, a]));

  for (const mat of materials) {
    const adj = adjustmentByMaterial.get(mat.id);
    const effectiveAvailable = round2(mat.availableQty * (adj ? adj.availableQtyMultiplier : 1));
    const effectiveEta = Math.max(0, round2(mat.restockEtaHour + (adj ? adj.delayHours : 0)));

    ledger.set(mat.id, {
      spec: mat,
      initialAvailableQty: effectiveAvailable,
      restockQty: mat.restockQty,
      effectiveRestockEtaHour: effectiveEta,
      remainingBeforeRestock: effectiveAvailable,
      totalRemaining: round2(effectiveAvailable + mat.restockQty),
      totalRequiredQty: 0,
      totalConsumedQty: 0,
      delayedOrderCodes: new Set<string>(),
      shortageQty: 0,
    });
  }

  for (const order of orders) {
    for (const [matId, qty] of getOrderMaterialNeeds(order).entries()) {
      const mat = ledger.get(matId);
      if (mat) {
        mat.totalRequiredQty = round2(mat.totalRequiredQty + qty);
      }
    }
  }

  return ledger;
}

export function evaluateMaterialReadyHour(
  order: ProductionOrder,
  atHour: number,
  ledger: Map<string, MaterialRuntimeState>
): { readyHour: number; shortfallByMaterial: Array<{ materialId: string; shortfall: number }> } {
  const needs = getOrderMaterialNeeds(order);
  let readyHour = atHour;
  const shortfallByMaterial: Array<{ materialId: string; shortfall: number }> = [];

  for (const [matId, qtyNeeded] of needs.entries()) {
    const mat = ledger.get(matId);
    if (!mat) {
      shortfallByMaterial.push({ materialId: matId, shortfall: qtyNeeded });
      readyHour = Number.POSITIVE_INFINITY;
      continue;
    }

    if (atHour >= mat.effectiveRestockEtaHour - EPS) {
      if (qtyNeeded > mat.totalRemaining + EPS) {
        shortfallByMaterial.push({ materialId: matId, shortfall: round2(qtyNeeded - mat.totalRemaining) });
        readyHour = Number.POSITIVE_INFINITY;
      }
      continue;
    }

    if (qtyNeeded <= mat.remainingBeforeRestock + EPS) {
      continue;
    }
    if (qtyNeeded <= mat.totalRemaining + EPS) {
      readyHour = Math.max(readyHour, mat.effectiveRestockEtaHour);
    } else {
      shortfallByMaterial.push({ materialId: matId, shortfall: round2(qtyNeeded - mat.totalRemaining) });
      readyHour = Number.POSITIVE_INFINITY;
    }
  }

  return { readyHour, shortfallByMaterial };
}

export function reserveOrderMaterials(
  order: ProductionOrder,
  atHour: number,
  ledger: Map<string, MaterialRuntimeState>
): number {
  const needs = getOrderMaterialNeeds(order);
  let materialWaitHours = 0;

  for (const [matId, qtyNeeded] of needs.entries()) {
    const mat = ledger.get(matId);
    if (!mat) continue;

    if (qtyNeeded > mat.remainingBeforeRestock + EPS && atHour >= mat.effectiveRestockEtaHour - EPS) {
      materialWaitHours = Math.max(materialWaitHours, round2(mat.effectiveRestockEtaHour));
      mat.delayedOrderCodes.add(order.orderCode);
    }

    mat.totalConsumedQty = round2(mat.totalConsumedQty + qtyNeeded);
    mat.totalRemaining = Math.max(0, round2(mat.totalRemaining - qtyNeeded));
    if (atHour < mat.effectiveRestockEtaHour - EPS) {
      mat.remainingBeforeRestock = Math.max(0, round2(mat.remainingBeforeRestock - qtyNeeded));
    }
  }

  return materialWaitHours;
}

export function summarizeMaterialLedger(ledger: Map<string, MaterialRuntimeState>): {
  summaries: MaterialLedgerSummary[];
  bottleneckMaterialId: string | null;
} {
  const raw: MaterialLedgerSummary[] = Array.from(ledger.values()).map((mat) => {
    const remaining = round2(mat.totalRemaining);
    return {
      materialId: mat.spec.id,
      name: mat.spec.name,
      unit: mat.spec.unit,
      initialAvailableQty: mat.initialAvailableQty,
      restockQty: mat.restockQty,
      effectiveRestockEtaHour: mat.effectiveRestockEtaHour,
      totalRequiredQty: mat.totalRequiredQty,
      totalConsumedQty: mat.totalConsumedQty,
      remainingQtyAfterHorizon: remaining,
      reorderThreshold: mat.spec.reorderThreshold,
      belowReorderThreshold: remaining <= mat.spec.reorderThreshold,
      shortageQty: mat.shortageQty,
      delayedOrderCodes: Array.from(mat.delayedOrderCodes),
      isBottleneck: false,
    };
  });

  let bottleneckMaterialId: string | null = null;
  let highestPressure = 0;
  for (const mat of raw) {
    const pressure = mat.shortageQty * 100 + mat.delayedOrderCodes.length * 20 + (mat.belowReorderThreshold ? 5 : 0);
    if (pressure > highestPressure) {
      highestPressure = pressure;
      bottleneckMaterialId = mat.materialId;
    }
  }

  return {
    bottleneckMaterialId,
    summaries: raw.map((m) => ({
      ...m,
      isBottleneck: m.materialId === bottleneckMaterialId,
    })),
  };
}
