import { describe, expect, it } from "vitest";
import {
  calcManualExpenseGstTotals,
  buildPrivateSnapshotFromLines,
} from "@/lib/services/purchase-expense-summary";

describe("manual expense GST (CASE 02–04)", () => {
  it("CASE 02: Quotation & VO public/private GST independent", () => {
    const pub = calcManualExpenseGstTotals(10000, true);
    expect(pub.gst).toBe(900);
    expect(pub.total).toBe(10900);
    const priv = calcManualExpenseGstTotals(7000, true);
    expect(priv.gst).toBe(630);
    expect(priv.total).toBe(7630);
    expect(calcManualExpenseGstTotals(10000, false).gst).toBe(0);
    expect(calcManualExpenseGstTotals(7000, false).gst).toBe(0);
  });

  it("CASE 03: Custom expense rows independent", () => {
    const aPub = calcManualExpenseGstTotals(500, true);
    expect(aPub.gst).toBe(45);
    expect(aPub.total).toBe(545);
    const aPriv = calcManualExpenseGstTotals(300, true);
    expect(aPriv.gst).toBe(27);
    expect(aPriv.total).toBe(327);
    const bPub = calcManualExpenseGstTotals(200, false);
    expect(bPub.total).toBe(200);
    const bPriv = calcManualExpenseGstTotals(100, false);
    expect(bPriv.total).toBe(100);
  });

  it("CASE 04: Grand total composition (categories zero)", () => {
    const q = calcManualExpenseGstTotals(10000, true);
    const a = calcManualExpenseGstTotals(500, true);
    const b = calcManualExpenseGstTotals(200, false);
  const before = q.beforeGst + a.beforeGst + b.beforeGst;
    const gst = q.gst + a.gst + b.gst;
    const total = q.total + a.total + b.total;
    expect(before).toBe(10700);
    expect(gst).toBe(945);
    expect(total).toBe(11645);
    const qPriv = calcManualExpenseGstTotals(7000, true);
    const aPriv = calcManualExpenseGstTotals(300, true);
    const bPriv = calcManualExpenseGstTotals(100, false);
    expect(qPriv.beforeGst + aPriv.beforeGst + bPriv.beforeGst).toBe(7400);
    expect(qPriv.gst + aPriv.gst + bPriv.gst).toBe(657);
    expect(qPriv.total + aPriv.total + bPriv.total).toBe(8057);
  });

  it("buildPrivateSnapshotFromLines keeps line ids", () => {
    const lines = [
      { id: "a", name: "A", amountSgd: 1, publicGstEnabled: false },
      { id: "b", name: "B", amountSgd: 2, publicGstEnabled: true },
    ];
    const snap = buildPrivateSnapshotFromLines(lines, {
      quotation: { costBeforeGstSgd: 10, gstEnabled: true },
      customByLineId: { a: { costBeforeGstSgd: 3, gstEnabled: false } },
    });
    expect(snap.quotation.costBeforeGstSgd).toBe(10);
    expect(snap.customByLineId.a?.costBeforeGstSgd).toBe(3);
    expect(snap.customByLineId.b).toEqual({
      costBeforeGstSgd: 0,
      gstEnabled: false,
    });
  });
});