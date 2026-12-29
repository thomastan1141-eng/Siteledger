import { describe, expect, it } from "vitest";
import { mapPurchase } from "@/lib/services/purchases";

describe("public gstEnabled on purchase documents", () => {
  it("GST-DATA-01: missing gstEnabled reads as false", () => {
    const item = mapPurchase(
      "p1",
      {
        projectId: "proj",
        category: "LIGHTING",
        itemName: "Lamp",
        currency: "SGD",
        quantity: 1,
        unitPriceSGD: 100,
        unitPriceRMB: 0,
        purchaseStatus: "TO_CONFIRM",
        createdBy: "u1",
      },
      0.19,
    );
    expect(item.gstEnabled).toBe(false);
  });

  it("GST-DATA-03: public gstEnabled is preserved on map", () => {
    const item = mapPurchase(
      "p2",
      {
        projectId: "proj",
        category: "LIGHTING",
        itemName: "Lamp",
        currency: "SGD",
        quantity: 1,
        unitPriceSGD: 100,
        gstEnabled: true,
        purchaseStatus: "TO_CONFIRM",
        createdBy: "u1",
      },
      0.19,
    );
    expect(item.gstEnabled).toBe(true);
    expect(item.totalSGD).toBe(109);
  });
});