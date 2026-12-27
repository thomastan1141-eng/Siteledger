import { describe, expect, it, vi } from "vitest";
import {
  peekCalendarRangeCache,
  setCalendarRangeCache,
} from "@/lib/cache/calendar-memory-cache";
import type { DailyPlan } from "@/lib/types";
import {
  patchPurchasesCategoryCache,
  peekCachedListPurchases,
} from "@/lib/cache/cached-data";
import { appMemoryCache } from "@/lib/cache/memory-cache";
import { scopedCacheKey } from "@/lib/cache/scoped-fetch";
import { STALE } from "@/lib/cache/stale-times";
import type { PurchaseItem } from "@/lib/types";

describe("CACHE-TEST-010..012 purchases & calendar", () => {
  it("CACHE-TEST-010 calendar range cache hit", () => {
    const scope = "uid|ws|pid|s";
    const plans = [{ date: "2024-03-01" } as DailyPlan];
    setCalendarRangeCache(scope, {
      plans,
      startDate: "2024-01-01",
      endDate: "2024-12-31",
      monthKeys: ["2024-03"],
    });
    const hit = peekCalendarRangeCache(scope, "2024-01-01", "2024-12-31");
    expect(hit?.entry.plans).toEqual(plans);
    expect(hit?.fresh).toBe(true);
  });

  it("CACHE-TEST-011 purchases category keys differ by category", async () => {
    const uid = "u-purch";
    const base = {
      projectId: "p1",
      workspaceId: "w1",
      clientOnly: false,
      includePrivateCost: true,
      rmbToSgdRate: 0.19,
    };
    const item = { id: "i1", itemName: "Lamp" } as PurchaseItem;
    appMemoryCache.set(
      scopedCacheKey(
        uid,
        "purchases:p1:w1:LIGHTING:staff:cost:0.19",
      ),
      [item],
      STALE.purchases,
    );
    patchPurchasesCategoryCache(uid, { ...base, category: "LIGHTING" }, () => [
      item,
    ]);
    const lighting = peekCachedListPurchases(uid, {
      ...base,
      category: "LIGHTING",
    });
    const kitchen = peekCachedListPurchases(uid, {
      ...base,
      category: "KITCHEN_APPLIANCES",
    });
    expect(lighting?.length).toBe(1);
    expect(kitchen).toBeUndefined();
  });

  it("CACHE-TEST-012 patch single purchase row without full invalidation", () => {
    const uid = "u-patch";
    const key = {
      projectId: "p1",
      workspaceId: "w1",
      category: "LIGHTING" as const,
      clientOnly: false,
      includePrivateCost: true,
      rmbToSgdRate: 0.19,
    };
    appMemoryCache.set(
      scopedCacheKey(uid, "purchases:p1:w1:LIGHTING:staff:cost:0.19"),
      [
        { id: "a", quantity: 1 } as PurchaseItem,
        { id: "b", quantity: 2 } as PurchaseItem,
      ],
      STALE.purchases,
    );
    patchPurchasesCategoryCache(uid, key, (list) => list);
    patchPurchasesCategoryCache(uid, key, (list) =>
      list.map((row) =>
        row.id === "a" ? ({ ...row, quantity: 9 } as PurchaseItem) : row,
      ),
    );
    const list = peekCachedListPurchases(uid, key);
    expect(list?.find((r) => r.id === "a")?.quantity).toBe(9);
    expect(list?.find((r) => r.id === "b")?.quantity).toBe(2);
  });
});