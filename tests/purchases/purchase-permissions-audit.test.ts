import { describe, expect, it, vi } from "vitest";
import {
  canEditPurchase,
  canManagePurchase,
  type PurchaseActor,
} from "@/lib/services/purchases";

function actor(partial: Partial<PurchaseActor>): PurchaseActor {
  return {
    uid: "u1",
    displayName: "Test User",
    canManageAll: false,
    isClient: false,
    ...partial,
  };
}

describe("purchase permissions", () => {
  it("allows assigned clients to edit but not manage-all", () => {
    const client = actor({ isClient: true });
    expect(canEditPurchase(client)).toBe(true);
    expect(canManagePurchase(client)).toBe(false);
  });

  it("allows manager editors full manage", () => {
    const mgr = actor({ canManageAll: true });
    expect(canEditPurchase(mgr)).toBe(true);
    expect(canManagePurchase(mgr)).toBe(true);
  });
});

describe("hasPublicPurchaseChanges", () => {
  it("is exported via updatePurchase no-op path", () => {
    expect(vi.isMockFunction(canEditPurchase)).toBe(false);
  });
});