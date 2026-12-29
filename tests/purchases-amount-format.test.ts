import { describe, expect, it } from "vitest";
import {
  calcPurchaseTotals,
  formatPurchaseRmb,
  formatPurchaseSgd,
  parseMoney,
} from "@/lib/money";

describe("formatPurchaseSgd / formatPurchaseRmb", () => {
  it("FORMAT-01: 699 -> $699.00", () => {
    expect(formatPurchaseSgd(699)).toBe("$699.00");
  });

  it("FORMAT-02: 1489 -> $1,489.00", () => {
    expect(formatPurchaseSgd(1489)).toBe("$1,489.00");
  });

  it("FORMAT-03: 421.2 -> $421.20", () => {
    expect(formatPurchaseSgd(421.2)).toBe("$421.20");
  });

  it("FORMAT-04: RMB 220 -> ￥220.00", () => {
    expect(formatPurchaseRmb(220)).toBe("￥220.00");
  });

  it("FORMAT-06: zero amounts", () => {
    expect(formatPurchaseSgd(0)).toBe("$0.00");
    expect(formatPurchaseRmb(0)).toBe("￥0.00");
  });
});

describe("GST-DISPLAY public amounts", () => {
  it("GST-DISPLAY-01: $699 + 9% GST", () => {
    const t = calcPurchaseTotals({
      currency: "SGD",
      quantity: 1,
      unitPriceRMB: 0,
      unitPriceSGD: 699,
      rmbToSgdRate: 0.19,
      gstEnabled: true,
    });
    expect(t.publicGstAmount).toBe(62.91);
    expect(t.totalSGD).toBe(761.91);
    expect(formatPurchaseSgd(t.publicGstAmount!)).toBe("$62.91");
    expect(formatPurchaseSgd(t.totalSGD)).toBe("$761.91");
  });

  it("GST-DISPLAY-02: qty 2 × $500", () => {
    const t = calcPurchaseTotals({
      currency: "SGD",
      quantity: 2,
      unitPriceRMB: 0,
      unitPriceSGD: 500,
      rmbToSgdRate: 0.19,
      gstEnabled: true,
    });
    expect(t.publicGstAmount).toBe(90);
    expect(t.totalSGD).toBe(1090);
  });

  it("FORMAT-07: parseMoney strips commas", () => {
    expect(parseMoney("1,489.00")).toBe(1489);
  });
});