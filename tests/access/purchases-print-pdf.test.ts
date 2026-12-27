import { describe, expect, it } from "vitest";
import {
  formatLightingSpecsInline,
  mapPurchaseItemsToPdfRows,
  sanitizePdfFilenamePart,
} from "@/lib/purchases-print-pdf/map-pdf-rows";
import type { PurchaseItem } from "@/lib/types";

describe("Purchases Print PDF V4 mapping", () => {
  it("formats lighting specs inline with  ·  separators", () => {
    const s = formatLightingSpecsInline({
      watt: "12W",
      fittingColour: "Black",
      colourTemperature: "3000K",
      cutOutSize: "75mm",
    });
    expect(s).toBe("12W  ·  Black  ·  3000K  ·  Cut-out 75mm");
  });

  it("maps only whitelist fields", () => {
    const item = {
      id: "1",
      itemName: "Downlight",
      description: "Line one\nLine two",
      locations: ["Kitchen", "Living"],
      quantity: 3,
      lightingSpecifications: {
        watt: "12W",
        fittingColour: "White",
        colourTemperature: "3000K",
        cutOutSize: "75",
      },
      unitPriceRMB: 99,
      unitCost: 50,
      purchaseStatus: "PURCHASED",
      action: "internal",
    } as PurchaseItem;
    const row = mapPurchaseItemsToPdfRows("LIGHTING", [item])[0]!;
    expect(row.serial).toBe(1);
    expect(row.quantity).toBe("3");
    expect(row.location).toBe("Kitchen / Living");
    expect(row).not.toHaveProperty("unitPriceRMB");
    expect(JSON.stringify(row)).not.toContain("unitCost");
    expect(JSON.stringify(row)).not.toContain("PURCHASED");
  });

  it("sanitizes filename parts", () => {
    expect(sanitizePdfFilenamePart('Test: "Addr"')).toBe("Test Addr");
  });

  it("paginates 11 fixture rows into two pages (6 + 5)", async () => {
    const { generateSchedulePdfBytes } = await import(
      "@/lib/purchases-print-pdf/generate-schedule-pdf"
    );
    const { PDFDocument } = await import("pdf-lib");
    const rows = Array.from({ length: 11 }, (_, i) => ({
      serial: i + 1,
      itemName: `Item ${i + 1}`,
      specifications: "",
      description: "Desc",
      quantity: "1",
      location: "Room",
    }));
    const bytes = await generateSchedulePdfBytes({
      title: "Lighting Schedule",
      projectAddress: "Sample Address",
      rows,
      imageBytes: rows.map(() => null),
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
  }, 60_000);
});