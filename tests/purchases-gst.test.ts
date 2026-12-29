import { describe, expect, it } from "vitest";
import { calcPurchaseTotals, PURCHASE_GST_RATE } from "@/lib/money";
import {
  resolvePurchaseCostBreakdown,
  summarizeCategory,
} from "@/lib/services/purchases";
import type { PurchaseItem } from "@/lib/types";

function item(overrides: Partial<PurchaseItem> = {}): PurchaseItem {
  return {
    id: "p1",
    projectId: "proj",
    companyId: "ws",
    category: "KITCHEN_APPLIANCES",
    itemName: "Oven",
    description: "",
    locations: [],
    photos: [],
    purchaseResponsibility: "STUDIO",
    currency: "SGD",
    quantity: 2,
    unitPriceRMB: 0,
    unitPriceSGD: 500,
    totalRMB: 0,
    totalSGD: 1000,
    purchaseStatus: "TO_CONFIRM",
    createdBy: "u1",
    updatedBy: "u1",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    unitCost: 500,
    ...overrides,
  };
}

describe("calcPurchaseTotals public GST", () => {
  it("GST-CALC-01: SGD unit price with GST increases Total SGD", () => {
    const t = calcPurchaseTotals({
      currency: "SGD",
      quantity: 2,
      unitPriceRMB: 0,
      unitPriceSGD: 500,
      rmbToSgdRate: 0.19,
      gstEnabled: true,
    });
    expect(t.baseTotalSGD).toBe(1000);
    expect(t.publicGstAmount).toBe(90);
    expect(t.totalSGD).toBe(1090);
  });

  it("GST-CALC-03: disabled GST leaves base total", () => {
    const t = calcPurchaseTotals({
      currency: "SGD",
      quantity: 2,
      unitPriceRMB: 0,
      unitPriceSGD: 500,
      rmbToSgdRate: 0.19,
      gstEnabled: false,
    });
    expect(t.totalSGD).toBe(1000);
    expect(t.publicGstAmount).toBe(0);
  });

  it("GST-CALC-04: RMB items never accrue public GST", () => {
    const t = calcPurchaseTotals({
      currency: "RMB",
      quantity: 2,
      unitPriceRMB: 500,
      unitPriceSGD: 0,
      rmbToSgdRate: 0.19,
      gstEnabled: true,
    });
    expect(t.totalSGD).toBe(190);
  });
});

describe("resolvePurchaseCostBreakdown GST", () => {
  it("GST-001: SGD item with GST enabled applies 9%", () => {
    const b = resolvePurchaseCostBreakdown(
      item({ quantity: 2, unitCost: 500, gstEnabled: true }),
      0.19,
    );
    expect(b).not.toBeNull();
    // unit cost stored as RMB: 2*500=1000 RMB → 190 SGD base
    expect(b!.baseCostSgd).toBe(190);
    expect(b!.gstAmount).toBe(17.1);
    expect(b!.totalCostSgd).toBe(207.1);
    expect(PURCHASE_GST_RATE).toBe(0.09);
  });

  it("GST-002: SGD item without GST flag has zero GST", () => {
    const b = resolvePurchaseCostBreakdown(
      item({ gstEnabled: false }),
      0.19,
    );
    expect(b!.gstAmount).toBe(0);
    expect(b!.totalCostSgd).toBe(b!.baseCostSgd);
  });

  it("GST-003: RMB currency never accrues GST", () => {
    const b = resolvePurchaseCostBreakdown(
      item({
        currency: "RMB",
        quantity: 2,
        unitCost: 500,
        gstEnabled: true,
      }),
      0.19,
    );
    expect(b!.gstAmount).toBe(0);
    expect(b!.totalCostSgd).toBe(190);
  });

  it("GST-005/006: quantity and rounding to two decimals", () => {
    const b = resolvePurchaseCostBreakdown(
      item({ quantity: 3, unitCost: 33.33, gstEnabled: true }),
      0.19,
    );
    expect(b!.baseCostSgd).toBe(19);
    expect(b!.gstAmount).toBe(1.71);
    expect(b!.totalCostSgd).toBe(20.71);
  });

  it("GST-007: missing gstEnabled behaves as false", () => {
    const b = resolvePurchaseCostBreakdown(
      item({ gstEnabled: undefined }),
      0.19,
    );
    expect(b!.gstAmount).toBe(0);
  });
});

describe("summarizeCategory GST totals", () => {
  it("GST-014: category summary matches row breakdown", () => {
    const rows = [
      item({ id: "a", gstEnabled: true, quantity: 2, unitCost: 500 }),
      item({
        id: "b",
        currency: "RMB",
        quantity: 1,
        unitCost: 1000,
        gstEnabled: true,
      }),
    ];
    const summary = summarizeCategory(rows, 0.19);
    const expectedGst = resolvePurchaseCostBreakdown(
      rows[0],
      0.19,
    )!.gstAmount;
    expect(summary.totalGst).toBe(expectedGst);
    expect(summary.totalCostSGD).toBe(
      resolvePurchaseCostBreakdown(rows[0], 0.19)!.totalCostSgd +
        resolvePurchaseCostBreakdown(rows[1], 0.19)!.totalCostSgd,
    );
  });
});