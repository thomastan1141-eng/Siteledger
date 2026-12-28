import {
  patchPurchasesCategoryCache,
  type PurchasesListKey,
} from "@/lib/cache/cached-data";
import { updateProject } from "@/lib/services/projects";
import {
  recalculatePurchaseTotals,
  updatePurchase,
  type PurchaseActor,
  type PurchaseInput,
} from "@/lib/services/purchases";
import type { PurchaseCategory, PurchaseItem } from "@/lib/types";

export const PURCHASE_CATEGORIES_SAVE: PurchaseCategory[] = [
  "LIGHTING",
  "KITCHEN_APPLIANCES",
  "BATHROOM_SANITARY",
  "FURNITURE",
];

export type PurchasesDraftState = {
  projectId: string;
  workspaceId: string;
  rateBaseline: number;
  rateDraft: number;
  rateDirty: boolean;
  patchesByCategory: Record<
    PurchaseCategory,
    Record<string, Partial<PurchaseInput>>
  >;
};

export function emptyPurchasesDraft(
  projectId: string,
  workspaceId: string,
  rate: number,
): PurchasesDraftState {
  return {
    projectId,
    workspaceId,
    rateBaseline: rate,
    rateDraft: rate,
    rateDirty: false,
    patchesByCategory: {
      LIGHTING: {},
      KITCHEN_APPLIANCES: {},
      BATHROOM_SANITARY: {},
      FURNITURE: {},
    },
  };
}

export function applyPatchesToItem(
  item: PurchaseItem,
  patch: Partial<PurchaseInput>,
): PurchaseItem {
  return { ...item, ...patch } as PurchaseItem;
}

export function mergeCategoryItems(
  items: PurchaseItem[],
  patches: Record<string, Partial<PurchaseInput>>,
): PurchaseItem[] {
  if (!Object.keys(patches).length) return items;
  return items.map((item) => {
    const p = patches[item.id];
    return p ? applyPatchesToItem(item, p) : item;
  });
}

export async function flushPurchasesDraft(
  uid: string,
  draft: PurchasesDraftState,
  actor: PurchaseActor,
): Promise<{ rate: number }> {
  let effectiveRate = draft.rateBaseline;
  if (draft.rateDirty && draft.rateDraft !== draft.rateBaseline) {
    await updateProject(
      draft.projectId,
      { purchaseSettings: { rmbToSgdRate: draft.rateDraft } },
      draft.workspaceId,
    );
    await recalculatePurchaseTotals(
      draft.projectId,
      draft.rateDraft,
      actor,
      draft.workspaceId,
    );
    effectiveRate = draft.rateDraft;
  }

  const errors: Error[] = [];
  for (const category of PURCHASE_CATEGORIES_SAVE) {
    const patches = draft.patchesByCategory[category];
    const ids = Object.keys(patches);
    for (const id of ids) {
      const patch = patches[id];
      if (!patch || !Object.keys(patch).length) continue;
      try {
        const next = await updatePurchase(
          draft.projectId,
          id,
          patch,
          actor,
          effectiveRate,
          draft.workspaceId,
        );
        const key: PurchasesListKey = {
          projectId: draft.projectId,
          workspaceId: draft.workspaceId,
          category,
          clientOnly: actor.isClient,
          includePrivateCost: actor.canManageAll,
          rmbToSgdRate: effectiveRate,
        };
        patchPurchasesCategoryCache(uid, key, (list) =>
          list.map((row) => (row.id === next.id ? next : row)),
        );
      } catch (err) {
        errors.push(
          err instanceof Error ? err : new Error("Purchase save failed"),
        );
      }
    }
  }

  if (errors.length) {
    throw errors[0];
  }

  return { rate: effectiveRate };
}