import { describe, expect, it } from "vitest";
import {
  purchaseCategoryPublicSummary,
  summarizeCategory,
} from "@/lib/services/purchases";
import type { PurchaseItem } from "@/lib/types";

function item(overrides: Partial<PurchaseItem> = {}): PurchaseItem {
  return {
    id: "p1",
    projectId: "proj",
    companyId: "ws",
    category: "KITCHEN_APPLIANCES",
    itemName: "Test",
    description: "",
    locations: [],
    photos: [],
    purchaseResponsibility: "STUDIO",
    currency: "SGD",
    quantity: 1,
    unitPriceRMB: 0,
    unitPriceSGD: 0,
    totalRMB: 0,
    totalSGD: 0,
    purchaseStatus: "TO_CONFIRM",
    createdBy: "u1",
    updatedBy: "u1",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("summarizeCategory public sub / gst / total", () => {
  it("CASE 01: SGD item GST enabled", () => {
    const summary = summarizeCategory(
      [
        item({
          quantity: 2,
          unitPriceSGD: 699,
          gstEnabled: true,
        }),
      ],
      0.19,
    );
    expect(summary.publicSubTotalSGD).toBe(1398);
    expect(summary.totalPublicGst).toBe(125.82);
    expect(summary.totalSGD).toBe(1523.82);
  });

  it("CASE 02: SGD item GST disabled", () => {
    const summary = summarizeCategory(
      [
        item({
          quantity: 1,
          unitPriceSGD: 421.2,
          gstEnabled: false,
        }),
      ],
      0.19,
    );
    expect(summary.publicSubTotalSGD).toBe(421.2);
    expect(summary.totalPublicGst).toBe(0);
    expect(summary.totalSGD).toBe(421.2);
  });

  it("CASE 03: RMB item at rate", () => {
    const summary = summarizeCategory(
      [
        item({
          currency: "RMB",
          quantity: 1,
          unitPriceRMB: 500,
          unitPriceSGD: 0,
          totalRMB: 500,
          gstEnabled: true,
        }),
      ],
      0.19,
    );
    expect(summary.totalRMB).toBe(500);
    expect(summary.publicSubTotalSGD).toBe(95);
    expect(summary.totalPublicGst).toBe(0);
    expect(summary.totalSGD).toBe(95);
  });

  it("CASE 04: mixed GST and RMB items sum per line", () => {
    const summary = summarizeCategory(
      [
        item({
          id: "a",
          quantity: 1,
          unitPriceSGD: 100,
          gstEnabled: true,
        }),
        item({
          id: "b",
          quantity: 1,
          unitPriceSGD: 50,
          gstEnabled: false,
        }),
        item({
          id: "c",
          currency: "RMB",
          quantity: 1,
          unitPriceRMB: 1000,
          gstEnabled: true,
        }),
      ],
      0.19,
    );
    expect(summary.publicSubTotalSGD).toBe(100 + 50 + 190);
    expect(summary.totalPublicGst).toBe(9);
    expect(summary.totalSGD).toBe(349);
  });

  it("CASE 05: private cost excluded from public totals", () => {
    const summary = summarizeCategory(
      [
        item({
          quantity: 2,
          unitPriceSGD: 699,
          gstEnabled: true,
          unitCost: 400,
        }),
      ],
      0.19,
    );
    expect(summary.totalSGD).toBe(1523.82);
    expect(summary.totalCostSgdBeforeGst).toBeGreaterThan(0);
    expect(summary.totalGst).toBeGreaterThan(0);
    expect(summary.totalCostSGD).toBeGreaterThan(summary.totalCostSgdBeforeGst);
    const pub = purchaseCategoryPublicSummary(summary);
    expect(pub.totalSgd).toBe(summary.totalSGD);
    expect(pub.gstSgd).toBe(summary.totalPublicGst);
  });

  it("CASE 06: empty category shows zeros", () => {
    const summary = summarizeCategory([], 0.19);
    expect(summary.count).toBe(0);
    expect(summary.publicSubTotalSGD).toBe(0);
    expect(summary.totalPublicGst).toBe(0);
    expect(summary.totalSGD).toBe(0);
    expect(summary.totalCostSGD).toBe(0);
  });
});