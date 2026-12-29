// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  attachPurchaseRowGestureGuard,
  shouldSuppressPurchaseRowClick,
} from "@/components/progress/purchase-row-gesture";

describe("purchase row gesture guard", () => {
  it("ROW-CLICK-01: suppresses click after pointer started on input", () => {
    const root = document.createElement("div");
    root.innerHTML =
      '<table><tr class="site-purchase-row"><td><input /></td></tr></table>';
    document.body.appendChild(root);
    const input = root.querySelector("input")!;
    attachPurchaseRowGestureGuard(root);
    input.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 }),
    );
    input.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 1 }),
    );
    expect(shouldSuppressPurchaseRowClick()).toBe(true);
    root.remove();
  });

  it("ROW-CLICK-06: normal click not suppressed without gesture", () => {
    expect(shouldSuppressPurchaseRowClick()).toBe(false);
  });
});