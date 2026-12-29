"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  ImagePlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { SecureStorageImage } from "@/components/media/secure-storage-image";
import {
  SiteButton,
  SiteField,
  SiteInput,
  SiteSelect,
  SiteTextarea,
} from "@/components/progress/primitives";
import { useAuth } from "@/lib/auth-context";
import {
  calcPurchaseTotals,
  emptyLightingSpecs,
  formatLightingSpecs,
  formatPurchaseRmb,
  formatPurchaseSgd,
  formatRmb,
  formatSgd,
  parseMoney,
  roundMoney,
} from "@/lib/money";
import {
  canViewPrivatePurchaseCost,
  createPurchase,
  deletePurchase,
  duplicatePurchase,
  removePurchasePhoto,
  purchaseCategoryShowsRmbColumns,
  resolvePurchaseCostBreakdown,
  summarizeCategory,
  updatePurchase,
  uploadPurchasePhotos,
  type PurchaseActor,
  type PurchaseInput,
} from "@/lib/services/purchases";
import {
  PurchaseAmountReadonly,
  PurchaseInlineMoney,
} from "@/components/progress/purchase-inline-money";
import { isPurchaseRowInteractiveTarget } from "@/components/progress/purchase-row-interactive";
import {
  attachPurchaseRowGestureGuard,
  shouldSuppressPurchaseRowClick,
} from "@/components/progress/purchase-row-gesture";
import {
  cachedListAllPurchases,
  cachedListPurchases,
  getRememberedPurchasesCategory,
  invalidatePurchasesForProject,
  peekCachedListPurchases,
  setRememberedPurchasesCategory,
  type PurchasesListKey,
} from "@/lib/cache/cached-data";
import { PurchasesExpenseSummary } from "@/components/progress/purchases-expense-summary";
import { SiteSaveButton } from "@/components/ui/site-save-button";
import { useInlineSaveFeedback } from "@/components/ui/inline-save-feedback";
import { usePersistedDraft } from "@/lib/hooks/use-persisted-draft";
import { useBackdropPointerDismiss } from "@/lib/hooks/use-backdrop-pointer-dismiss";
import {
  emptyPurchasesDraft,
  flushPurchasesDraft,
  mergeCategoryItems,
  type PurchasesDraftState,
} from "@/lib/purchases-persist-draft";
import type {
  LightingSpecifications,
  Project,
  PurchaseCategory,
  PurchaseCurrency,
  PurchaseItem,
  PurchasePhoto,
  PurchaseResponsibility,
  PurchaseStatus,
  ColleaguePermissions,
} from "@/lib/types";
import {
  DEFAULT_PURCHASE_LOCATIONS,
  DEFAULT_RMB_TO_SGD_RATE,
  PURCHASE_CATEGORY_LABELS,
  PURCHASE_CURRENCY_LABELS,
  PURCHASE_PRODUCT_CATEGORIES,
  PURCHASE_RESPONSIBILITY_LABELS,
  PURCHASE_STATUS_LABELS,
  PURCHASES_NAV_LABELS,
  isPurchaseProductCategory,
  type PurchasesNavKey,
} from "@/lib/types";
import {
  PURCHASES_NAV_TAB_ICONS,
  PURCHASES_NAV_TAB_LABELS,
} from "@/lib/purchases-nav-ui";

const NAV_KEYS: PurchasesNavKey[] = [
  ...PURCHASE_PRODUCT_CATEGORIES,
  "EXPENSE_SUMMARY",
];

const purchasesDraftStore = new Map<string, PurchasesDraftState>();

function purchasesDraftKey(uid: string, projectId: string) {
  return `${uid}:${projectId}`;
}

function getPurchasesDraft(
  uid: string,
  projectId: string,
  workspaceId: string,
  rateBaseline: number,
): PurchasesDraftState {
  const key = purchasesDraftKey(uid, projectId);
  const existing = purchasesDraftStore.get(key);
  if (existing) return existing;
  const created = emptyPurchasesDraft(projectId, workspaceId, rateBaseline);
  purchasesDraftStore.set(key, created);
  return created;
}

type PendingPhoto = {
  id: string;
  file: File;
  previewUrl: string;
};

function isExternalFileDrag(e: { dataTransfer: DataTransfer | null }) {
  if (!e.dataTransfer) return false;
  return Array.from(e.dataTransfer.types).includes("Files");
}

/** Same effective filter as PhotoField file input accept="image/*". */
function imageFilesFromFileList(files: FileList | File[]): File[] {
  return Array.from(files).filter(
    (file) =>
      file.type.startsWith("image/") ||
      /\.(jpe?g|png|gif|webp|avif|bmp|heic|heif)$/i.test(file.name),
  );
}

function appendPendingPhotosFromFiles(
  files: FileList | File[],
  ctx: {
    pending: PendingPhoto[];
    existing: PurchasePhoto[];
    coverImageUrl?: string;
  },
  onPendingChange: (photos: PendingPhoto[]) => void,
  onCoverChange: (url: string, pendingId?: string | null) => void,
) {
  const imageFiles = imageFilesFromFileList(files);
  if (!imageFiles.length) return;
  const added: PendingPhoto[] = imageFiles.map((file) => ({
    id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    file,
    previewUrl: URL.createObjectURL(file),
  }));
  onPendingChange([...ctx.pending, ...added]);
  if (!ctx.coverImageUrl && !ctx.existing.length && added[0]) {
    onCoverChange(added[0].previewUrl, added[0].id);
  }
}

function bindExternalFileDrop(
  onFiles: (files: File[]) => void,
): {
  onDragOverCapture: (e: DragEvent) => void;
  onDropCapture: (e: DragEvent) => void;
} {
  return {
    onDragOverCapture: (e) => {
      if (!isExternalFileDrag(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    },
    onDropCapture: (e) => {
      if (!isExternalFileDrag(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const picked = imageFilesFromFileList(e.dataTransfer.files);
      if (picked.length) onFiles(picked);
    },
  };
}

/** Local Add/Edit form state — unfilled numeric fields use null (empty input). */
type PurchaseFormState = Omit<
  PurchaseInput,
  "quantity" | "unitPriceRMB" | "unitPriceSGD" | "unitCost"
> & {
  quantity: number | null;
  unitPriceRMB: number | null;
  unitPriceSGD: number | null;
  unitCost: number | null;
};

function defaultForm(
  category: PurchaseCategory,
  asOwner: boolean,
): PurchaseFormState {
  return {
    category,
    itemName: "",
    description: "",
    locations: [],
    ...(category === "LIGHTING"
      ? { lightingSpecifications: emptyLightingSpecs() }
      : {}),
    purchaseResponsibility: asOwner ? "OWNER" : "STUDIO",
    currency: "SGD",
    quantity: null,
    unitPriceRMB: null,
    unitPriceSGD: null,
    purchaseStatus: "TO_CONFIRM",
    action: "",
    photos: [],
    coverImageUrl: "",
    unitCost: null,
    gstEnabled: false,
  };
}

function parseOptionalMoney(raw: string): number | null {
  if (!raw.trim()) return null;
  const n = Number(String(raw).replace(/,/g, "").trim());
  return Number.isFinite(n) ? roundMoney(n) : null;
}

function summarizeLocations(locations: string[]) {
  if (!locations.length) return { preview: "—", extra: 0 };
  if (locations.length <= 2) {
    return { preview: locations.join(" / "), extra: 0 };
  }
  return {
    preview: `${locations[0]} / ${locations[1]}`,
    extra: locations.length - 2,
  };
}

function purchaseAuditLabel(name?: string, uid?: string) {
  const label = name?.trim() || uid?.trim();
  return label || "—";
}

/** Block arrow keys (no type=number spinners). */
function purchaseNumericInputKeyDown(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    e.preventDefault();
  }
}

function PurchaseGstCheckboxCell({
  item,
  editable,
  onPatch,
}: {
  item: PurchaseItem;
  editable: boolean;
  onPatch: (patch: Partial<PurchaseInput>) => void;
}) {
  const isSgd = item.currency === "SGD";
  const checked = isSgd && item.gstEnabled === true;
  const disabled = !isSgd || !editable;
  return (
    <td className="site-purchase-gst-cell">
      <span className="site-purchase-gst-check-wrap">
        <input
          type="checkbox"
          className="site-purchase-gst-checkbox"
          checked={checked}
          disabled={disabled}
          aria-label={
            isSgd
              ? `GST (9%) on ${item.itemName}`
              : `GST does not apply to ${item.itemName}`
          }
          onChange={(e) => {
            if (disabled) return;
            onPatch({ gstEnabled: e.target.checked });
          }}
        />
      </span>
    </td>
  );
}

function resolveCoverPhoto(item: PurchaseItem): PurchasePhoto | null {
  if (!item.photos?.length) return null;
  return (
    item.photos.find((p) => p.url && p.url === item.coverImageUrl) ||
    item.photos[0] ||
    null
  );
}

/** Table/card cover — thumbnail via getBlob, token-URL fallback for CLIENT. */
function PurchaseCoverThumb({ item }: { item: PurchaseItem }) {
  const cover = resolveCoverPhoto(item);
  if (cover?.storagePath && cover.storagePath !== "demo") {
    return (
      <SecureStorageImage
        storagePath={cover.storagePath}
        thumbnailPath={cover.thumbnailPath}
        fallbackUrl={cover.thumbnailUrl || cover.url}
        variant="thumb"
        alt=""
      />
    );
  }
  if (item.coverImageUrl || cover?.url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={cover?.url || item.coverImageUrl} alt="" />;
  }
  return <span>No photo</span>;
}

export function PurchasesPanel({
  project,
  onProjectUpdated,
  clientMode = false,
  access = null,
}: {
  project: Project;
  onProjectUpdated?: (project: Project) => void;
  clientMode?: boolean;
  /** Server-resolved Project access — creator or ACTIVE membership. Never
   *  derived from users/{uid}.role or company/workspace admin. */
  access?: {
    isOwner: boolean;
    effectivePermissions: ColleaguePermissions | null;
  } | null;
}) {
  const { profile } = useAuth();
  const remembered =
    profile?.uid && project.id
      ? getRememberedPurchasesCategory(profile.uid, project.id)
      : undefined;
  const [category, setCategory] = useState<PurchasesNavKey>(
    remembered || "LIGHTING",
  );
  const activeProductCategory = isPurchaseProductCategory(category)
    ? category
    : null;
  const [categoryTotals, setCategoryTotals] = useState<Partial<
    Record<PurchaseCategory, number>
  > | null>(null);
  const [categoryTotalsLoading, setCategoryTotalsLoading] = useState(false);
  const [categoryTotalsError, setCategoryTotalsError] = useState("");
  const [categoryProcurement, setCategoryProcurement] = useState<Partial<
    Record<PurchaseCategory, ReturnType<typeof summarizeCategory>>
  > | null>(null);
  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PurchaseItem | null>(null);
  const [gallery, setGallery] = useState<PurchaseItem | null>(null);
  const [error, setError] = useState("");
  const [printPdfBusy, setPrintPdfBusy] = useState(false);
  const [deletingPurchaseId, setDeletingPurchaseId] = useState<string | null>(
    null,
  );
  const purchaseTableScrollRef = useRef<HTMLDivElement>(null);
  const purchaseSaveFeedback = useInlineSaveFeedback();
  const [rateDraft, setRateDraft] = useState(
    String(project.purchaseSettings?.rmbToSgdRate ?? DEFAULT_RMB_TO_SGD_RATE),
  );
  const [rateDirty, setRateDirty] = useState(false);

  const rate =
    project.purchaseSettings?.rmbToSgdRate ?? DEFAULT_RMB_TO_SGD_RATE;
  const purchaseWs = project.workspaceId || project.companyId;
  const isCreator = Boolean(profile?.uid && project.createdBy === profile.uid);
  // Purchases management is creator-only or EDITOR-preset colleague only
  // (matches firestore.rules `editPurchases`) — never users/{uid}.role or
  // company/workspace admin. UPDATE_PROGRESS and VIEW_ONLY can view but
  // never manage Purchases.
  const canManageAllPurchases =
    !clientMode &&
    (isCreator || access?.effectivePermissions?.editPurchases === true);
  const canEditPurchases = Boolean(
    profile?.uid && (clientMode || canManageAllPurchases),
  );
  // Project-scoped actor passed to the write helpers below — derived
  // entirely from the resolved Project access, never the legacy global
  // users/{uid}.role. Firestore Rules independently re-enforce every write.
  const purchaseActor: PurchaseActor | null = profile
    ? {
        uid: profile.uid,
        displayName:
          profile.displayName?.trim() ||
          profile.email?.trim() ||
          profile.uid,
        canManageAll: canManageAllPurchases,
        isClient: clientMode,
      }
    : null;
  // Exchange-rate edits are Project-level settings — creator only, not a
  // global users/{uid}.role check. Firestore Rules re-enforce this on write.
  const canEditRate = !clientMode && isCreator;
  const effectiveRate = rateDirty
    ? parseMoney(rateDraft || String(rate))
    : rate;
  const rateValue = rateDirty ? rateDraft : String(rate);
  const expandTable = !clientMode;

  const purchasesParams = useMemo((): PurchasesListKey | null => {
    if (!profile?.uid || !project.id || !purchaseWs || !activeProductCategory) {
      return null;
    }
    return {
      projectId: project.id,
      workspaceId: purchaseWs,
      category: activeProductCategory,
      clientOnly: clientMode,
      includePrivateCost: canManageAllPurchases,
      rmbToSgdRate: effectiveRate,
    };
  }, [
    profile?.uid,
    project.id,
    purchaseWs,
    activeProductCategory,
    clientMode,
    canManageAllPurchases,
    effectiveRate,
  ]);

  const refreshCategoryTotals = useCallback(async () => {
    if (!profile?.uid || !project.id || !purchaseWs) return;
    setCategoryTotalsLoading(true);
    setCategoryTotalsError("");
    try {
      const includePrivateCost =
        canManageAllPurchases && !clientMode;
      const all = await cachedListAllPurchases(profile.uid, {
        projectId: project.id,
        workspaceId: purchaseWs,
        clientOnly: clientMode,
        includePrivateCost,
        rmbToSgdRate: effectiveRate,
      });
      const next: Partial<Record<PurchaseCategory, number>> = {};
      const procurement: Partial<
        Record<PurchaseCategory, ReturnType<typeof summarizeCategory>>
      > = {};
      for (const cat of PURCHASE_PRODUCT_CATEGORIES) {
        const catItems = all.filter((p) => p.category === cat);
        const summary = summarizeCategory(catItems, effectiveRate);
        next[cat] = summary.totalSGD;
        if (includePrivateCost) procurement[cat] = summary;
      }
      setCategoryTotals(next);
      setCategoryProcurement(includePrivateCost ? procurement : null);
    } catch {
      setCategoryTotals(null);
      setCategoryTotalsError("Could not load purchase category totals.");
    } finally {
      setCategoryTotalsLoading(false);
    }
  }, [
    canManageAllPurchases,
    clientMode,
    effectiveRate,
    profile?.uid,
    project.id,
    purchaseWs,
  ]);

  async function reload(
    active: PurchaseCategory = activeProductCategory ?? "LIGHTING",
    force?: boolean,
  ) {
    if (!profile?.uid || !purchasesParams) return [];
    if (force) {
      invalidatePurchasesForProject(profile.uid, project.id, purchaseWs);
    }
    const list = await cachedListPurchases(profile.uid, {
      ...purchasesParams,
      category: active,
    });
    if (profile?.uid && purchaseWs) {
      const store = getPurchasesDraft(
        profile.uid,
        project.id,
        purchaseWs,
        rate,
      );
      setItems(mergeCategoryItems(list, store.patchesByCategory[active]));
    } else {
      setItems(list);
    }
    void refreshCategoryTotals();
    return list;
  }

  const persistPurchasesDraft = useCallback(
    async (draft: PurchasesDraftState) => {
      if (!profile?.uid || !purchaseActor || !purchaseWs) return;
      if (rateDirty) {
        draft.rateDirty = true;
        draft.rateDraft = parseMoney(rateDraft || String(rate));
      }
      if (draft.rateDirty && draft.rateDraft <= 0) {
        setError("Exchange rate must be greater than 0.");
        throw new Error("Invalid exchange rate");
      }
      const store = getPurchasesDraft(
        profile.uid,
        project.id,
        purchaseWs,
        rate,
      );
      Object.assign(store, structuredClone(draft));
      const { rate: savedRate } = await flushPurchasesDraft(
        profile.uid,
        store,
        purchaseActor,
      );
      const cleared: PurchasesDraftState["patchesByCategory"] = {
        LIGHTING: {},
        KITCHEN_APPLIANCES: {},
        BATHROOM_SANITARY: {},
        FURNITURE: {},
      };
      draft.patchesByCategory = cleared;
      draft.rateBaseline = savedRate;
      draft.rateDraft = savedRate;
      draft.rateDirty = false;
      store.patchesByCategory = cleared;
      store.rateBaseline = savedRate;
      store.rateDraft = savedRate;
      store.rateDirty = false;
      setRateDirty(false);
      setRateDraft(String(savedRate));
      if (savedRate !== rate) {
        onProjectUpdated?.({
          ...project,
          purchaseSettings: { rmbToSgdRate: savedRate },
        });
      }
    },
    [
      profile?.uid,
      purchaseActor,
      purchaseWs,
      project,
      rate,
      rateDirty,
      rateDraft,
      category,
      onProjectUpdated,
      purchasesParams,
    ],
  );

  const {
    saveUiState,
    setBaseline,
    updateDraft,
    manualSave,
    isDirty,
  } = usePersistedDraft<PurchasesDraftState>({
    enabled: Boolean(canEditPurchases && activeProductCategory && profile?.uid),
    save: persistPurchasesDraft,
    onManualSaveSuccess: () => purchaseSaveFeedback.reportSuccess(),
    onManualSaveError: () => purchaseSaveFeedback.reportError(),
  });

  useEffect(() => {
    if (!profile?.uid || !purchaseWs) return;
    const store = getPurchasesDraft(
      profile.uid,
      project.id,
      purchaseWs,
      rate,
    );
    if (!store.rateDirty) {
      store.rateBaseline = rate;
      store.rateDraft = rate;
    }
    if (!isDirty()) setBaseline(structuredClone(store));
  }, [project.id, rate, profile?.uid, purchaseWs, setBaseline, isDirty]);

  const commitFocusedPurchaseField = useCallback(() => {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active.closest(".site-purchases") &&
      (active.tagName === "INPUT" || active.tagName === "TEXTAREA")
    ) {
      active.blur();
    }
  }, []);

  const onToolbarSave = useCallback(() => {
    const dirty = isDirty() || rateDirty;
    if (!dirty) {
      purchaseSaveFeedback.reportNoChanges();
      return;
    }
    purchaseSaveFeedback.startSaving();
    commitFocusedPurchaseField();
    window.setTimeout(() => void manualSave(), 0);
  }, [
    commitFocusedPurchaseField,
    isDirty,
    manualSave,
    purchaseSaveFeedback,
    rateDirty,
  ]);

  useEffect(() => {
    void refreshCategoryTotals();
  }, [refreshCategoryTotals]);

  useEffect(() => {
    if (!profile?.uid || !purchasesParams) return;
    setRememberedPurchasesCategory(profile.uid, project.id, category);
    const cached = peekCachedListPurchases(profile.uid, purchasesParams);
    if (cached?.length) {
      const store = getPurchasesDraft(
        profile.uid,
        project.id,
        purchaseWs,
        rate,
      );
      setItems(
        mergeCategoryItems(cached, store.patchesByCategory[activeProductCategory!]),
      );
      setLoading(false);
    }
    let cancelled = false;
    void cachedListPurchases(profile.uid, purchasesParams)
      .then((list) => {
        if (cancelled) return;
        const store = getPurchasesDraft(
          profile.uid,
          project.id,
          purchaseWs,
          rate,
        );
        setItems(
          mergeCategoryItems(list, store.patchesByCategory[activeProductCategory!]),
        );
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setItems([]);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [profile?.uid, purchasesParams, activeProductCategory, category, project.id]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const hay = `${item.itemName}\n${item.description}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, search]);

  const summary = useMemo(
    () => summarizeCategory(filtered, effectiveRate),
    [filtered, effectiveRate],
  );
  const showPrivateCost = canViewPrivatePurchaseCost(purchaseActor);

  useEffect(() => {
    const root = purchaseTableScrollRef.current;
    if (!root) return;
    return attachPurchaseRowGestureGuard(root);
  }, [activeProductCategory, loading, filtered.length]);

  const galleryItem = useMemo(() => {
    if (!gallery) return null;
    return items.find((p) => p.id === gallery.id) ?? gallery;
  }, [gallery, items]);

  function patchItem(item: PurchaseItem, patch: Partial<PurchaseInput>) {
    if (!purchaseActor || !profile?.uid || !purchaseWs) return;
    const store = getPurchasesDraft(
      profile.uid,
      project.id,
      purchaseWs,
      rate,
    );
    if (!activeProductCategory) return;
    store.patchesByCategory[activeProductCategory] = {
      ...store.patchesByCategory[activeProductCategory],
      [item.id]: {
        ...store.patchesByCategory[activeProductCategory][item.id],
        ...patch,
      },
    };
    const merged = {
      ...item,
      ...store.patchesByCategory[activeProductCategory][item.id],
    } as PurchaseItem;
    setItems((prev) => prev.map((p) => (p.id === item.id ? merged : p)));
    if (gallery?.id === item.id) setGallery(merged);
    updateDraft(() => structuredClone(store));
  }

  function onRateInputChange(value: string) {
    if (!canEditRate) return;
    setRateDirty(true);
    setRateDraft(value);
    if (!profile?.uid || !purchaseWs) return;
    const store = getPurchasesDraft(
      profile.uid,
      project.id,
      purchaseWs,
      rate,
    );
    store.rateDirty = true;
    store.rateDraft = parseMoney(value || String(rate));
    updateDraft(() => structuredClone(store));
  }

  async function onPrintPdf() {
    if (printPdfBusy) return;
    if (!activeProductCategory) return;
    const printCategory = activeProductCategory;
    commitFocusedPurchaseField();
    window.setTimeout(async () => {
      if (!filtered.length) {
        setError("No items in this category to print.");
        return;
      }
      setPrintPdfBusy(true);
      setError("");
      try {
        const { printPurchasesSchedulePdf } = await import(
          "@/lib/purchases-print-pdf/print-purchases-schedule"
        );
        await printPurchasesSchedulePdf({
          category: printCategory,
          project,
          items: filtered,
          includePrivateCost: showPrivateCost,
          rmbToSgdRate: effectiveRate,
        });
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not generate PDF.",
        );
      } finally {
        setPrintPdfBusy(false);
      }
    }, 0);
  }

  const summaryRateGroup = (
    <div className="site-purchase-rate-group">
      <span className="site-purchase-rate-label">Rate:</span>
      {canEditRate ? (
        <input
          className="site-purchase-rate-input"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={rateValue}
          onChange={(e) => onRateInputChange(e.target.value)}
          onKeyDown={(e) => {
            purchaseNumericInputKeyDown(e);
            if (e.key === "Enter") {
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
            }
          }}
          aria-label="RMB to SGD rate"
        />
      ) : (
        <strong className="site-purchase-rate-readonly">{rate}</strong>
      )}
    </div>
  );

  return (
    <div
      className="site-purchases"
      data-full-table={expandTable ? "true" : "false"}
    >
      <div className="site-purchase-tabs">
        <div
          className="site-purchase-tabs-inner"
          role="tablist"
          aria-label="Purchases categories"
        >
          {NAV_KEYS.map((key) => {
            const TabIcon = PURCHASES_NAV_TAB_ICONS[key];
            return (
              <button
                key={key}
                type="button"
                role="tab"
                className="site-purchase-sub-tab"
                data-active={category === key}
                aria-selected={category === key}
                onClick={() => {
                  setCategory(key);
                  if (isPurchaseProductCategory(key)) setLoading(true);
                }}
              >
                <TabIcon className="site-purchase-sub-tab-icon" aria-hidden />
                <span>{PURCHASES_NAV_TAB_LABELS[key]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {activeProductCategory ? (
        <div className="site-purchase-summary-simple">
          <div className="site-purchase-summary-main">
            <strong>{PURCHASE_CATEGORY_LABELS[activeProductCategory]}</strong>
            <span>{summary.count} items</span>
            {activeProductCategory &&
            purchaseCategoryShowsRmbColumns(activeProductCategory) ? (
              <span>Total RMB {formatPurchaseRmb(summary.totalRMB)}</span>
            ) : null}
            <span>Total SGD {formatPurchaseSgd(summary.totalSGD)}</span>
            {showPrivateCost ? (
              <>
                {activeProductCategory &&
                purchaseCategoryShowsRmbColumns(activeProductCategory) ? (
                  <span>
                    Total Cost RMB {formatPurchaseRmb(summary.totalCostRMB)}
                  </span>
                ) : null}
                <span>
                  Total Cost GST {formatPurchaseSgd(summary.totalGst)}
                </span>
                <span>
                  Total Cost SGD {formatPurchaseSgd(summary.totalCostSGD)}
                </span>
              </>
            ) : null}
          </div>
          {summaryRateGroup}
        </div>
      ) : (
        <div className="site-purchase-summary-simple">
          <div className="site-purchase-summary-main">
            <strong>{PURCHASES_NAV_LABELS.EXPENSE_SUMMARY}</strong>
          </div>
          {summaryRateGroup}
        </div>
      )}

      {activeProductCategory ? (
        <div className="site-purchase-toolbar">
          <div className="site-purchase-search">
            <Search size={15} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search item name or description…"
            />
          </div>
          <SiteButton
            type="button"
            variant="accent"
            disabled={printPdfBusy}
            onClick={() => void onPrintPdf()}
          >
            {printPdfBusy ? "Generating..." : "Print PDF"}
          </SiteButton>
          {canEditPurchases ? (
            <SiteButton
              type="button"
              variant="accent"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus size={16} /> Add item
            </SiteButton>
          ) : null}
          {canEditPurchases ? (
            <SiteSaveButton
              className="site-purchase-toolbar-save"
              state={saveUiState}
              feedback={purchaseSaveFeedback}
              onSave={() => onToolbarSave()}
            />
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p style={{ color: "var(--site-danger)", fontSize: 13 }}>{error}</p>
      ) : null}

      {!activeProductCategory ? (
        <PurchasesExpenseSummary
          projectId={project.id}
          workspaceId={purchaseWs}
          rate={effectiveRate}
          categoryTotals={categoryTotals}
          categoryProcurement={categoryProcurement}
          totalsLoading={categoryTotalsLoading}
          totalsError={categoryTotalsError}
          actor={purchaseActor}
          clientMode={clientMode}
          showPrivateCost={showPrivateCost}
        />
      ) : loading ? (
        <p className="site-3d-empty">Loading…</p>
      ) : !filtered.length ? (
        <div className="site-empty">
          <strong>No items in {PURCHASE_CATEGORY_LABELS[activeProductCategory]}</strong>
          <p style={{ marginTop: 8 }}>Add products for this sheet.</p>
        </div>
      ) : (
        <>
          <div className="site-purchase-desktop">
            <div className="purchase-table-full-width">
              <div
                ref={purchaseTableScrollRef}
                className="purchase-table-scroll site-purchase-table-wrap"
              >
                <table
                  className={[
                    "site-purchase-table",
                    "site-purchase-table-simple",
                    activeProductCategory === "LIGHTING"
                      ? "is-lighting"
                      : "is-simple",
                    showPrivateCost ? "is-with-cost" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  <colgroup>
                    <col className="col-photo" />
                    <col className="col-item" />
                    <col className="col-desc" />
                    <col className="col-location" />
                    {activeProductCategory === "LIGHTING" ? (
                      <col className="col-specs" />
                    ) : null}
                    <col className="col-by" />
                    <col className="col-qty" />
                    <col className="col-unit" />
                    <col className="col-gst" />
                    {activeProductCategory &&
                    purchaseCategoryShowsRmbColumns(activeProductCategory) ? (
                      <col className="col-rmb" />
                    ) : null}
                    <col className="col-gst-amt-public" />
                    <col className="col-sgd" />
                    {showPrivateCost ? (
                      <>
                        <col className="col-cost" />
                        {activeProductCategory &&
                        purchaseCategoryShowsRmbColumns(activeProductCategory) ? (
                          <col className="col-total-cost" />
                        ) : null}
                        <col className="col-gst-amt-cost" />
                        <col className="col-total-cost-sgd" />
                      </>
                    ) : null}
                    <col className="col-status" />
                    <col className="col-created-by" />
                    <col className="col-updated-by" />
                    <col className="col-action" />
                    <col className="col-more" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>Photo</th>
                      <th>Item</th>
                      <th>Description</th>
                      <th>Location</th>
                      {activeProductCategory === "LIGHTING" ? (
                        <th>Specifications</th>
                      ) : null}
                      <th>Purchased by</th>
                      <th className="site-purchase-qty-h">Qty</th>
                      <th>Unit Price</th>
                      <th className="site-purchase-gst-h">GST</th>
                      {activeProductCategory &&
                      purchaseCategoryShowsRmbColumns(activeProductCategory) ? (
                        <th>Total RMB</th>
                      ) : null}
                      <th>GST Amount</th>
                      <th>Total SGD</th>
                      {showPrivateCost ? (
                        <>
                          <th>Cost</th>
                          {activeProductCategory &&
                          purchaseCategoryShowsRmbColumns(
                            activeProductCategory,
                          ) ? (
                            <th>Total Cost RMB</th>
                          ) : null}
                          <th>GST Amount</th>
                          <th>Total Cost SGD</th>
                        </>
                      ) : null}
                      <th>Status</th>
                      <th>Created by</th>
                      <th>Updated by</th>
                      <th>Action</th>
                      <th>More</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((item) => (
                      <PurchaseRow
                        key={item.id}
                        item={item}
                        showLightingSpecs={activeProductCategory === "LIGHTING"}
                        showRmbColumns={purchaseCategoryShowsRmbColumns(
                          activeProductCategory,
                        )}
                        showPrivateCost={showPrivateCost}
                        canManageAll={canManageAllPurchases}
                        canEdit={canEditPurchases}
                        clientMode={clientMode}
                        rate={effectiveRate}
                        onGallery={() => setGallery(item)}
                        onEdit={() => {
                          setEditing(item);
                          setFormOpen(true);
                        }}
                        onPatch={(patch) => patchItem(item, patch)}
                        onDuplicate={async () => {
                          if (!purchaseActor) return;
                          await duplicatePurchase(
                            project.id,
                            item.id,
                            purchaseActor,
                            rate,
                            purchaseWs,
                          );
                          await reload(activeProductCategory, true);
                        }}
                        onDelete={async () => {
                          if (!purchaseActor || deletingPurchaseId) return;
                          if (!confirm(`Delete “${item.itemName}”?`)) return;
                          setDeletingPurchaseId(item.id);
                          setError("");
                          try {
                            await deletePurchase(
                              project.id,
                              item.id,
                              purchaseActor,
                              purchaseWs,
                            );
                            if (profile?.uid && purchaseWs) {
                              const store = getPurchasesDraft(
                                profile.uid,
                                project.id,
                                purchaseWs,
                                rate,
                              );
                              for (const cat of PURCHASE_PRODUCT_CATEGORIES) {
                                delete store.patchesByCategory[cat][item.id];
                              }
                              updateDraft(() => structuredClone(store));
                            }
                            await reload(activeProductCategory, true);
                            void refreshCategoryTotals();
                            purchaseSaveFeedback.reportSuccess();
                          } catch (err) {
                            const message =
                              err instanceof Error
                                ? err.message
                                : "Could not delete this item.";
                            setError(message);
                            purchaseSaveFeedback.reportError();
                          } finally {
                            setDeletingPurchaseId(null);
                          }
                        }}
                        deleteBusy={deletingPurchaseId === item.id}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="site-purchase-mobile">
            {filtered.map((item) => {
              const cardLive = calcPurchaseTotals({
                currency: item.currency,
                quantity: item.quantity,
                unitPriceRMB: item.unitPriceRMB,
                unitPriceSGD: item.unitPriceSGD,
                rmbToSgdRate: rate,
                gstEnabled: item.gstEnabled,
              });
              return (
              <article
                key={item.id}
                className="site-purchase-card"
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  if (shouldSuppressPurchaseRowClick()) return;
                  if (isPurchaseRowInteractiveTarget(e.target)) return;
                  setGallery(item);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setGallery(item);
                  }
                }}
              >
                <div className="site-purchase-card-photo">
                  <PurchaseCoverThumb item={item} />
                </div>
                <div className="site-purchase-card-body">
                  <strong>{item.itemName}</strong>
                  <div className="site-purchase-desc-preview">
                    {item.description || "—"}
                  </div>
                  <LocationSummary locations={item.locations} />
                  {item.category === "LIGHTING" &&
                  formatLightingSpecs(item.lightingSpecifications) ? (
                    <pre className="site-purchase-spec-block">
                      {formatLightingSpecs(item.lightingSpecifications)}
                    </pre>
                  ) : null}
                  <p>
                    {PURCHASE_RESPONSIBILITY_LABELS[item.purchaseResponsibility]}{" "}
                    · Qty {item.quantity}
                  </p>
                  <p>
                    {item.category === "LIGHTING" &&
                    item.currency !== "SGD" ? (
                      <>
                        {formatPurchaseRmb(item.totalRMB)} ·{" "}
                      </>
                    ) : null}
                    {formatPurchaseSgd(cardLive.totalSGD)}
                  </p>
                  {showPrivateCost ? (
                    <p>
                      {(() => {
                        const costs = resolvePurchaseCostBreakdown(item, rate);
                        const showRmb = purchaseCategoryShowsRmbColumns(
                          item.category,
                        );
                        return (
                          <>
                            Cost{" "}
                            {costs
                              ? formatPurchaseRmb(item.unitCost as number)
                              : "—"}
                            {" · "}
                            Cost GST{" "}
                            {costs && item.currency === "SGD"
                              ? formatPurchaseSgd(costs.gstAmount)
                              : "—"}
                            {showRmb ? (
                              <>
                                {" · "}
                                Total Cost RMB{" "}
                                {costs
                                  ? formatPurchaseRmb(costs.totalCostRmb)
                                  : "—"}
                              </>
                            ) : null}
                            {" · "}
                            Total Cost SGD{" "}
                            {costs
                              ? formatPurchaseSgd(costs.totalCostSgd)
                              : "—"}
                          </>
                        );
                      })()}
                    </p>
                  ) : null}
                  <span
                    className="site-purchase-status"
                    data-status={item.purchaseStatus}
                  >
                    {PURCHASE_STATUS_LABELS[item.purchaseStatus]}
                  </span>
                  {item.action ? (
                    <p className="site-purchase-card-action">{item.action}</p>
                  ) : null}
                  {canEditPurchases ? (
                    <div
                      style={{ display: "flex", gap: 8, marginTop: 8 }}
                      data-purchase-row-ignore
                    >
                      <button
                        type="button"
                        className="site-chip"
                        onClick={() => {
                          setEditing(item);
                          setFormOpen(true);
                        }}
                      >
                        Edit
                      </button>
                    </div>
                  ) : null}
                </div>
              </article>
            );
            })}
          </div>
        </>
      )}

      {formOpen ? (
        <PurchaseFormSheet
          category={activeProductCategory ?? editing?.category ?? "LIGHTING"}
          rate={effectiveRate}
          user={purchaseActor}
          initial={editing}
          clientMode={clientMode}
          showPrivateCost={showPrivateCost}
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          onSaved={async (draft, pending, removedIds, coverPendingId) => {
            if (!purchaseActor) return;
            let saved: PurchaseItem;
            if (editing) {
              for (const photoId of removedIds) {
                await removePurchasePhoto(
                  project.id,
                  editing.id,
                  photoId,
                  purchaseActor,
                  rate,
                  purchaseWs,
                );
              }
              saved = await updatePurchase(
                project.id,
                editing.id,
                draft,
                purchaseActor,
                rate,
                purchaseWs,
              );
            } else {
              saved = await createPurchase(
                project.id,
                {
                  ...draft,
                  category: activeProductCategory ?? draft.category,
                },
                purchaseActor,
                rate,
                purchaseWs,
              );
            }
            if (pending.length) {
              const beforeCount = saved.photos.length;
              saved = await uploadPurchasePhotos(
                project.id,
                saved.id,
                pending.map((p) => p.file),
                purchaseActor,
                rate,
                undefined,
                purchaseWs,
              );
              if (coverPendingId) {
                const idx = pending.findIndex((p) => p.id === coverPendingId);
                const coverPhoto =
                  idx >= 0 ? saved.photos[beforeCount + idx] : undefined;
                if (coverPhoto?.url) {
                  saved = await updatePurchase(
                    project.id,
                    saved.id,
                    { coverImageUrl: coverPhoto.url },
                    purchaseActor,
                    rate,
                    purchaseWs,
                  );
                }
              }
            }
            if (profile?.uid && purchaseWs) {
              const store = getPurchasesDraft(
                profile.uid,
                project.id,
                purchaseWs,
                rate,
              );
              for (const cat of PURCHASE_PRODUCT_CATEGORIES) {
                delete store.patchesByCategory[cat][saved.id];
              }
              updateDraft(() => structuredClone(store));
            }
            setFormOpen(false);
            setEditing(null);
            await reload(activeProductCategory ?? "LIGHTING", true);
          }}
        />
      ) : null}

      {galleryItem ? (
        <PurchaseGallery
          item={galleryItem}
          user={purchaseActor}
          canManage={canEditPurchases}
          showPrivateCost={showPrivateCost}
          projectId={project.id}
          workspaceId={purchaseWs}
          rate={effectiveRate}
          onClose={() => setGallery(null)}
          onChanged={async () => {
            const openId = galleryItem.id;
            const list = await reload(activeProductCategory ?? "LIGHTING", true);
            const next = list.find((p) => p.id === openId);
            if (next) setGallery(next);
          }}
        />
      ) : null}
    </div>
  );
}

function LocationSummary({ locations }: { locations: string[] }) {
  const { preview, extra } = summarizeLocations(locations);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(
    null,
  );
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const labelId = useId();
  const canExpand = locations.length > 0;

  function place() {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = 240;
    const left = Math.min(
      Math.max(12, rect.left),
      window.innerWidth - width - 12,
    );
    const top = Math.min(rect.bottom + 8, window.innerHeight - 12);
    setCoords({ top, left });
  }

  function openPopover() {
    if (!canExpand) return;
    place();
    setOpen(true);
  }

  function closePopover() {
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t)) return;
      if (popoverRef.current?.contains(t)) return;
      setOpen(false);
    }
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onScroll() {
      place();
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (open) closePopover();
      else openPopover();
    } else if (e.key === "Escape") {
      closePopover();
    }
  }

  const label = locations.length
    ? `${locations.length} locations: ${locations.join(", ")}`
    : "No locations";

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="site-purchase-location-summary"
        aria-expanded={open}
        aria-describedby={open ? labelId : undefined}
        aria-label={label}
        disabled={!canExpand}
        onMouseEnter={() => {
          if (window.matchMedia("(hover: hover)").matches) openPopover();
        }}
        onMouseLeave={(e) => {
          if (!window.matchMedia("(hover: hover)").matches) return;
          const next = e.relatedTarget as Node | null;
          if (popoverRef.current?.contains(next)) return;
          closePopover();
        }}
        onClick={() => {
          if (window.matchMedia("(hover: hover)").matches) return;
          if (open) closePopover();
          else openPopover();
        }}
        onKeyDown={onKeyDown}
      >
        {preview}
        {extra > 0 ? (
          <span className="site-purchase-location-extra"> +{extra}</span>
        ) : null}
      </button>
      {open && coords && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              id={labelId}
              role="tooltip"
              className="site-purchase-location-popover"
              style={{ top: coords.top, left: coords.left }}
              onMouseEnter={() => setOpen(true)}
              onMouseLeave={closePopover}
            >
              <ul>
                {locations.map((loc) => (
                  <li key={loc}>{loc}</li>
                ))}
              </ul>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function DescriptionSummary({ description }: { description: string }) {
  const text = description.trim();
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(
    null,
  );
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const labelId = useId();
  const canExpand = Boolean(text);

  function place() {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = 280;
    const left = Math.min(
      Math.max(12, rect.left),
      window.innerWidth - width - 12,
    );
    const top = Math.min(rect.bottom + 8, window.innerHeight - 12);
    setCoords({ top, left });
  }

  function openPopover() {
    if (!canExpand) return;
    place();
    setOpen(true);
  }

  function closePopover() {
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t)) return;
      if (popoverRef.current?.contains(t)) return;
      setOpen(false);
    }
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onScroll() {
      place();
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (open) closePopover();
      else openPopover();
    } else if (e.key === "Escape") {
      closePopover();
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="site-purchase-desc-summary"
        aria-expanded={open}
        aria-describedby={open ? labelId : undefined}
        aria-label={text || "No description"}
        disabled={!canExpand}
        onMouseEnter={() => {
          if (window.matchMedia("(hover: hover)").matches) openPopover();
        }}
        onMouseLeave={(e) => {
          if (!window.matchMedia("(hover: hover)").matches) return;
          const next = e.relatedTarget as Node | null;
          if (popoverRef.current?.contains(next)) return;
          closePopover();
        }}
        onClick={() => {
          if (window.matchMedia("(hover: hover)").matches) return;
          if (open) closePopover();
          else openPopover();
        }}
        onFocus={() => openPopover()}
        onBlur={(e) => {
          const next = e.relatedTarget as Node | null;
          if (popoverRef.current?.contains(next)) return;
          closePopover();
        }}
        onKeyDown={onKeyDown}
      >
        {text || "—"}
      </button>
      {open && coords && text && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              id={labelId}
              role="tooltip"
              className="site-purchase-desc-popover"
              style={{ top: coords.top, left: coords.left }}
              onMouseEnter={() => setOpen(true)}
              onMouseLeave={closePopover}
            >
              <pre className="site-purchase-desc-block">{text}</pre>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

/**
 * Renders dropdown/menu content through a Portal into document.body,
 * positioned relative to `anchorRef` (fixed positioning, viewport-relative).
 * This keeps the menu completely outside the table's DOM subtree so it can
 * never be clipped by table/row/cell overflow or the horizontal scroll
 * container, and never affects table width or row height.
 */
function ActionMenu({
  anchorRef,
  onClose,
  align = "end",
  children,
}: {
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  align?: "start" | "end";
  children: ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(
    null,
  );

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const menu = menuRef.current;
    if (!anchor || !menu) return;
    const rect = anchor.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const width = menuRect.width || 160;
    const height = menuRect.height || 120;
    const gap = 6;

    const rawLeft = align === "end" ? rect.right - width : rect.left;
    const left = Math.min(
      Math.max(12, rawLeft),
      Math.max(12, window.innerWidth - width - 12),
    );

    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < height + gap + 12 && rect.top > height + gap + 12;
    const top = openUp
      ? Math.max(12, rect.top - height - gap)
      : Math.min(rect.bottom + gap, Math.max(12, window.innerHeight - height - 12));

    setCoords({ top, left });
  }, [anchorRef, align]);

  useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      const t = e.target as Node;
      if (anchorRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      onClose();
      function swallowNextClick(ev: MouseEvent) {
        ev.preventDefault();
        ev.stopPropagation();
        document.removeEventListener("click", swallowNextClick, true);
      }
      document.addEventListener("click", swallowNextClick, true);
    }
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    function onScroll() {
      onClose();
    }
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onClose);
    };
  }, [anchorRef, onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={menuRef}
      className="site-purchase-menu"
      style={{
        position: "fixed",
        top: coords ? coords.top : -9999,
        left: coords ? coords.left : -9999,
        visibility: coords ? "visible" : "hidden",
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

function PurchaseRow({
  item,
  showLightingSpecs,
  showRmbColumns,
  showPrivateCost,
  canManageAll,
  canEdit,
  clientMode,
  rate,
  onGallery,
  onEdit,
  onPatch,
  onDuplicate,
  onDelete,
  deleteBusy = false,
}: {
  item: PurchaseItem;
  showLightingSpecs: boolean;
  showRmbColumns: boolean;
  showPrivateCost: boolean;
  /** Creator or EDITOR-preset colleague — delete, duplicate, private cost. */
  canManageAll: boolean;
  canEdit: boolean;
  clientMode: boolean;
  rate: number;
  onGallery: () => void;
  onEdit: () => void;
  onPatch: (patch: Partial<PurchaseInput>) => void | Promise<void>;
  onDuplicate: () => void;
  onDelete: () => void | Promise<void>;
  deleteBusy?: boolean;
}) {
  const editable = canEdit;
  const [menuOpen, setMenuOpen] = useState(false);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const isSgd = item.currency === "SGD";
  const live = calcPurchaseTotals({
    currency: item.currency,
    quantity: item.quantity,
    unitPriceRMB: item.unitPriceRMB,
    unitPriceSGD: item.unitPriceSGD,
    rmbToSgdRate: rate,
    gstEnabled: item.gstEnabled,
  });
  const publicGstAmount = live.publicGstAmount ?? 0;
  const lightingText = formatLightingSpecs(item.lightingSpecifications);
  const costBreakdown = showPrivateCost
    ? resolvePurchaseCostBreakdown(item, rate)
    : null;
  const hasCost = costBreakdown != null;

  return (
    <tr
      className="site-purchase-row"
      onClick={(e) => {
        if (shouldSuppressPurchaseRowClick()) return;
        if (isPurchaseRowInteractiveTarget(e.target)) return;
        onGallery();
      }}
    >
      <td>
        <div className="site-purchase-thumb" aria-hidden>
          <PurchaseCoverThumb item={item} />
        </div>
      </td>
      <td>
        <strong className="site-purchase-item-name">{item.itemName}</strong>
      </td>
      <td className="site-purchase-desc-cell">
        <DescriptionSummary description={item.description} />
      </td>
      <td className="site-purchase-location-cell">
        <LocationSummary locations={item.locations} />
      </td>
      {showLightingSpecs ? (
        <td className="site-purchase-spec-cell">
          <pre className="site-purchase-spec-block">
            {lightingText || "—"}
          </pre>
        </td>
      ) : null}
      <td>
        {editable ? (
          <select
            className="site-purchase-inline"
            value={item.purchaseResponsibility}
            onChange={(e) =>
              onPatch({
                purchaseResponsibility: e.target
                  .value as PurchaseResponsibility,
              })
            }
          >
            <option value="STUDIO">Studio</option>
            <option value="OWNER">Owner</option>
          </select>
        ) : (
          PURCHASE_RESPONSIBILITY_LABELS[item.purchaseResponsibility]
        )}
      </td>
      <td className="site-purchase-qty-cell">
        {editable ? (
          <input
            className="site-purchase-inline site-purchase-qty"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={item.quantity}
            key={`qty-${item.id}-${item.quantity}`}
            onKeyDown={purchaseNumericInputKeyDown}
            onBlur={(e) => {
              const quantity = parseMoney(e.target.value);
              if (quantity !== item.quantity) onPatch({ quantity });
            }}
          />
        ) : (
          item.quantity
        )}
      </td>
      <td className="site-purchase-amount-cell site-purchase-unit-cell">
        <PurchaseInlineMoney
          currency={item.currency}
          value={isSgd ? item.unitPriceSGD : item.unitPriceRMB}
          editable={editable}
          onKeyDown={purchaseNumericInputKeyDown}
          onCommit={(next) => {
            if (next == null) return;
            if (isSgd) {
              if (next !== item.unitPriceSGD) onPatch({ unitPriceSGD: next });
            } else if (next !== item.unitPriceRMB) {
              onPatch({ unitPriceRMB: next });
            }
          }}
        />
      </td>
      <PurchaseGstCheckboxCell
        item={item}
        editable={editable}
        onPatch={onPatch}
      />
      {showRmbColumns ? (
        <td className="site-purchase-amount-cell">
          {isSgd ? (
            "—"
          ) : (
            <PurchaseAmountReadonly
              currency="RMB"
              value={live.totalRMB}
            />
          )}
        </td>
      ) : null}
      <td className="site-purchase-amount-cell">
        <PurchaseAmountReadonly
          currency="SGD"
          value={isSgd ? publicGstAmount : 0}
          forceSgd
        />
      </td>
      <td className="site-purchase-amount-cell">
        <PurchaseAmountReadonly currency="SGD" value={live.totalSGD} forceSgd />
      </td>
      {showPrivateCost ? (
        <>
          <td className="site-purchase-amount-cell site-purchase-cost-cell">
            <PurchaseInlineMoney
              currency="RMB"
              value={hasCost ? (item.unitCost as number) : null}
              editable={editable}
              allowEmpty
              onKeyDown={purchaseNumericInputKeyDown}
              onCommit={(next) => {
                if (next == null) {
                  if (hasCost) onPatch({ unitCost: null });
                  return;
                }
                if (!hasCost || next !== item.unitCost) {
                  onPatch({ unitCost: next });
                }
              }}
            />
          </td>
          {showRmbColumns ? (
            <td className="site-purchase-amount-cell">
              {costBreakdown ? (
                <PurchaseAmountReadonly
                  currency="RMB"
                  value={costBreakdown.totalCostRmb}
                />
              ) : null}
            </td>
          ) : null}
          <td className="site-purchase-amount-cell">
            {costBreakdown ? (
              <PurchaseAmountReadonly
                currency="SGD"
                value={isSgd ? costBreakdown.gstAmount : 0}
                forceSgd
              />
            ) : null}
          </td>
          <td className="site-purchase-amount-cell">
            {costBreakdown ? (
              <PurchaseAmountReadonly
                currency="SGD"
                value={costBreakdown.totalCostSgd}
                forceSgd
              />
            ) : null}
          </td>
        </>
      ) : null}
      <td>
        {editable ? (
          <select
            className="site-purchase-inline site-purchase-status-select"
            value={item.purchaseStatus}
            onChange={(e) =>
              onPatch({ purchaseStatus: e.target.value as PurchaseStatus })
            }
          >
            {Object.entries(PURCHASE_STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        ) : (
          <span
            className="site-purchase-status"
            data-status={item.purchaseStatus}
          >
            {PURCHASE_STATUS_LABELS[item.purchaseStatus]}
          </span>
        )}
      </td>
      <td className="site-purchase-audit-cell">
        {purchaseAuditLabel(item.createdByName, item.createdBy)}
      </td>
      <td className="site-purchase-audit-cell">
        {item.updatedBy
          ? purchaseAuditLabel(item.updatedByName, item.updatedBy)
          : "—"}
      </td>
      <td>
        {editable ? (
          <div className="site-purchase-action-wrap">
            <input
              className="site-purchase-inline site-purchase-action-input"
              defaultValue={item.action || ""}
              key={`action-${item.id}-${item.action || ""}`}
              placeholder="Next action…"
              onBlur={(e) => {
                const action = e.target.value.trim();
                if (action === (item.action || "")) return;
                onPatch({ action });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  (e.target as HTMLInputElement).blur();
                }
              }}
            />
          </div>
        ) : (
          item.action || "—"
        )}
      </td>
      <td className="site-purchase-more">
        <button
          ref={moreButtonRef}
          type="button"
          className="site-purchase-more-btn"
          data-purchase-row-ignore
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setMenuOpen((o) => !o);
          }}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label="More"
        >
          <MoreHorizontal size={14} />
        </button>
        {menuOpen ? (
          <ActionMenu
            anchorRef={moreButtonRef}
            onClose={() => setMenuOpen(false)}
          >
            {editable ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  onEdit();
                }}
              >
                <Pencil size={13} /> Edit
              </button>
            ) : null}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen(false);
                onGallery();
              }}
            >
              View photos
            </button>
            {canManageAll ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  void onDuplicate();
                }}
              >
                <Copy size={13} /> Duplicate
              </button>
            ) : null}
            {canEdit ? (
              <button
                type="button"
                className="site-purchase-menu-delete"
                disabled={deleteBusy}
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  void onDelete();
                }}
              >
                <Trash2 size={13} /> Delete
              </button>
            ) : null}
          </ActionMenu>
        ) : null}
      </td>
    </tr>
  );
}

function LocationPicker({
  value,
  onChange,
  allowCustom,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  allowCustom: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const selected = new Set(value);
  const rootRef = useRef<HTMLDivElement>(null);

  function toggle(loc: string) {
    if (selected.has(loc)) {
      onChange(value.filter((v) => v !== loc));
    } else {
      onChange([...value, loc]);
    }
  }

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const triggerLabel = !value.length
    ? "Select locations…"
    : value.length <= 2
      ? value.join(" / ")
      : `${value.length} locations selected`;

  return (
    <div className="site-purchase-locations" ref={rootRef}>
      <button
        type="button"
        className="site-purchase-location-trigger"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        {triggerLabel}
      </button>
      {value.length ? (
        <div className="site-purchase-location-tags">
          {value.map((loc) => (
            <button
              key={loc}
              type="button"
              className="site-purchase-location-tag"
              onClick={() => onChange(value.filter((v) => v !== loc))}
              aria-label={`Remove ${loc}`}
            >
              {loc}
              <X size={12} />
            </button>
          ))}
        </div>
      ) : null}
      {open ? (
        <div className="site-purchase-location-panel">
          <div className="site-purchase-location-grid">
            {DEFAULT_PURCHASE_LOCATIONS.map((loc) => (
              <label key={loc} className="site-stage-check">
                <input
                  type="checkbox"
                  checked={selected.has(loc)}
                  onChange={() => toggle(loc)}
                />
                <span>{loc}</span>
              </label>
            ))}
          </div>
          {allowCustom && selected.has("Others") ? (
            <div className="site-purchase-custom-loc">
              <SiteInput
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                placeholder="Custom location"
              />
              <SiteButton
                type="button"
                variant="soft"
                onClick={() => {
                  const name = custom.trim();
                  if (!name) return;
                  if (!value.includes(name)) onChange([...value, name]);
                  setCustom("");
                }}
              >
                Add location
              </SiteButton>
            </div>
          ) : null}
          <SiteButton
            type="button"
            variant="ghost"
            onClick={() => setOpen(false)}
          >
            Done
          </SiteButton>
        </div>
      ) : null}
    </div>
  );
}

function PhotoField({
  existing,
  coverImageUrl,
  pending,
  onExistingChange,
  onCoverChange,
  onPendingChange,
}: {
  existing: PurchasePhoto[];
  coverImageUrl?: string;
  pending: PendingPhoto[];
  onExistingChange: (photos: PurchasePhoto[]) => void;
  onCoverChange: (url: string, pendingId?: string | null) => void;
  onPendingChange: (photos: PendingPhoto[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  function moveExisting(index: number, delta: number) {
    const next = [...existing];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    const [row] = next.splice(index, 1);
    next.splice(target, 0, row);
    onExistingChange(next);
  }

  function movePending(index: number, delta: number) {
    const next = [...pending];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    const [row] = next.splice(index, 1);
    next.splice(target, 0, row);
    onPendingChange(next);
  }

  function removePending(id: string) {
    const target = pending.find((p) => p.id === id);
    if (target) URL.revokeObjectURL(target.previewUrl);
    const next = pending.filter((p) => p.id !== id);
    onPendingChange(next);
    if (target && coverImageUrl === target.previewUrl) {
      if (existing[0]) onCoverChange(existing[0].url, null);
      else if (next[0]) onCoverChange(next[0].previewUrl, next[0].id);
      else onCoverChange("", null);
    }
  }

  return (
    <div className="site-purchase-photo-field">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        hidden
        onChange={(e) => {
          appendPendingPhotosFromFiles(
            e.target.files || [],
            { pending, existing, coverImageUrl },
            onPendingChange,
            onCoverChange,
          );
          e.target.value = "";
        }}
      />
      <div className="site-purchase-photo-actions">
        <SiteButton
          type="button"
          variant="soft"
          onClick={() => inputRef.current?.click()}
        >
          <ImagePlus size={16} /> Upload photos
        </SiteButton>
        <span className="site-purchase-muted">
          Recommended: 1200 × 1200 px or larger for best display quality.
        </span>
        {pending.length ? (
          <span className="site-purchase-muted">
            {pending.length} photo{pending.length === 1 ? "" : "s"} selected
          </span>
        ) : null}
      </div>
      {existing.length || pending.length ? (
        <div className="site-purchase-photo-grid">
          {existing.map((photo, index) => (
            <PhotoThumb
              key={photo.id}
              url={photo.thumbnailUrl || photo.url}
              storagePath={photo.storagePath}
              thumbnailPath={photo.thumbnailPath}
              isCover={coverImageUrl === photo.url}
              onCover={() => onCoverChange(photo.url, null)}
              onRemove={() => {
                const next = existing.filter((p) => p.id !== photo.id);
                onExistingChange(next);
                if (coverImageUrl === photo.url) {
                  if (next[0]) onCoverChange(next[0].url, null);
                  else if (pending[0])
                    onCoverChange(pending[0].previewUrl, pending[0].id);
                  else onCoverChange("", null);
                }
              }}
              onLeft={() => moveExisting(index, -1)}
              onRight={() => moveExisting(index, 1)}
              canLeft={index > 0}
              canRight={index < existing.length - 1}
            />
          ))}
          {pending.map((photo, index) => (
            <PhotoThumb
              key={photo.id}
              url={photo.previewUrl}
              isCover={coverImageUrl === photo.previewUrl}
              pending
              onCover={() => onCoverChange(photo.previewUrl, photo.id)}
              onRemove={() => removePending(photo.id)}
              onLeft={() => movePending(index, -1)}
              onRight={() => movePending(index, 1)}
              canLeft={index > 0}
              canRight={index < pending.length - 1}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function PhotoThumb({
  url,
  storagePath,
  thumbnailPath,
  isCover,
  pending,
  onCover,
  onRemove,
  onLeft,
  onRight,
  canLeft,
  canRight,
}: {
  url: string;
  storagePath?: string;
  thumbnailPath?: string;
  isCover: boolean;
  pending?: boolean;
  onCover: () => void;
  onRemove: () => void;
  onLeft: () => void;
  onRight: () => void;
  canLeft: boolean;
  canRight: boolean;
}) {
  return (
    <div
      className="site-purchase-photo-thumb"
      data-cover={isCover}
      data-pending={pending ? "true" : "false"}
    >
      {storagePath && storagePath !== "demo" ? (
        <SecureStorageImage
          storagePath={storagePath}
          thumbnailPath={thumbnailPath}
          fallbackUrl={url}
          variant="thumb"
          alt=""
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" />
      )}
      <div className="site-purchase-photo-thumb-actions">
        <button type="button" onClick={onCover} disabled={isCover}>
          {isCover ? "Cover" : "Set cover"}
        </button>
        <button type="button" onClick={onRemove} aria-label="Remove photo">
          <Trash2 size={12} />
        </button>
        <button
          type="button"
          onClick={onLeft}
          disabled={!canLeft}
          aria-label="Move left"
        >
          <ChevronLeft size={12} />
        </button>
        <button
          type="button"
          onClick={onRight}
          disabled={!canRight}
          aria-label="Move right"
        >
          <ChevronRight size={12} />
        </button>
      </div>
    </div>
  );
}

function PurchaseFormSheet({
  category,
  rate,
  user,
  initial,
  clientMode,
  showPrivateCost,
  onClose,
  onSaved,
}: {
  category: PurchaseCategory;
  rate: number;
  user?: PurchaseActor | null;
  initial: PurchaseItem | null;
  clientMode: boolean;
  showPrivateCost: boolean;
  onClose: () => void;
  onSaved: (
    draft: PurchaseInput,
    pending: PendingPhoto[],
    removedIds: string[],
    coverPendingId: string | null,
  ) => void | Promise<void>;
}) {
  const initialPhotos = initial?.photos || [];
  const [form, setForm] = useState<PurchaseFormState>(() =>
    initial
      ? {
          category: initial.category,
          itemName: initial.itemName,
          description: initial.description,
          locations: [...initial.locations],
          ...(initial.category === "LIGHTING"
            ? {
                lightingSpecifications: {
                  ...emptyLightingSpecs(),
                  ...initial.lightingSpecifications,
                },
              }
            : {}),
          purchaseResponsibility: initial.purchaseResponsibility,
          currency: initial.currency,
          quantity: initial.quantity,
          unitPriceRMB: initial.unitPriceRMB,
          unitPriceSGD: initial.unitPriceSGD,
          purchaseStatus: initial.purchaseStatus,
          action: initial.action,
          photos: [...initialPhotos],
          coverImageUrl: initial.coverImageUrl || "",
          unitCost:
            initial.unitCost != null && Number.isFinite(initial.unitCost)
              ? initial.unitCost
              : null,
          gstEnabled: initial.gstEnabled === true,
        }
      : defaultForm(category, clientMode),
  );
  const [pending, setPending] = useState<PendingPhoto[]>([]);
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const [coverPendingId, setCoverPendingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const formSaveFeedback = useInlineSaveFeedback();
  const quantityForCalc = form.quantity ?? 0;
  const totals = calcPurchaseTotals({
    currency: form.currency,
    quantity: quantityForCalc,
    unitPriceRMB: form.unitPriceRMB ?? 0,
    unitPriceSGD: form.unitPriceSGD ?? 0,
    rmbToSgdRate: rate,
    gstEnabled: form.gstEnabled,
  });
  const isLighting = category === "LIGHTING";
  const isSgd = form.currency === "SGD";
  const formCostTotals =
    form.unitCost != null && Number.isFinite(form.unitCost)
      ? resolvePurchaseCostBreakdown(
          {
            quantity: quantityForCalc,
            unitCost: form.unitCost,
            currency: form.currency,
            gstEnabled: form.gstEnabled,
          },
          rate,
        )
      : null;

  useEffect(() => {
    return () => {
      pending.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resolvedCoverImageUrl =
    coverPendingId
      ? pending.find((p) => p.id === coverPendingId)?.previewUrl ||
        form.coverImageUrl
      : form.coverImageUrl;

  const formPhotoCtxRef = useRef({
    pending,
    existing: form.photos || [],
    coverImageUrl: resolvedCoverImageUrl,
  });
  formPhotoCtxRef.current = {
    pending,
    existing: form.photos || [],
    coverImageUrl: resolvedCoverImageUrl,
  };

  const onFormPhotoCoverChange = useCallback(
    (coverImageUrl: string, pendingId?: string | null) => {
      if (pendingId) {
        setCoverPendingId(pendingId);
        setForm((s) => ({ ...s, coverImageUrl }));
      } else {
        setCoverPendingId(null);
        setForm((s) => ({ ...s, coverImageUrl }));
      }
    },
    [],
  );

  const ingestFormPhotoFiles = useCallback(
    (files: File[]) => {
      appendPendingPhotosFromFiles(
        files,
        formPhotoCtxRef.current,
        (next) => {
          setPending(next);
          setCoverPendingId((id) =>
            id && !next.some((p) => p.id === id) ? null : id,
          );
        },
        onFormPhotoCoverChange,
      );
    },
    [onFormPhotoCoverChange],
  );

  const formFileDropHandlers = useMemo(
    () => bindExternalFileDrop(ingestFormPhotoFiles),
    [ingestFormPhotoFiles],
  );
  const backdropDismiss = useBackdropPointerDismiss(onClose);

  function setLighting<K extends keyof LightingSpecifications>(
    key: K,
    value: string,
  ) {
    setForm((s) => ({
      ...s,
      lightingSpecifications: {
        ...emptyLightingSpecs(),
        ...s.lightingSpecifications,
        [key]: value,
      },
    }));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (!form.itemName.trim()) {
      setError("Item name is required.");
      return;
    }
    formSaveFeedback.startSaving();
    setBusy(true);
    setError("");
    try {
      const draft: PurchaseInput = {
        ...form,
        category,
        quantity: form.quantity ?? 0,
        unitPriceRMB: form.unitPriceRMB ?? 0,
        unitPriceSGD: form.unitPriceSGD ?? 0,
        unitCost: form.unitCost,
        photos: form.photos || [],
        coverImageUrl: coverPendingId
          ? form.photos?.[0]?.url || ""
          : form.coverImageUrl || form.photos?.[0]?.url || "",
      };
      if (isLighting) {
        draft.lightingSpecifications =
          form.lightingSpecifications || emptyLightingSpecs();
      } else {
        delete draft.lightingSpecifications;
      }
      await onSaved(draft, pending, removedIds, coverPendingId);
      formSaveFeedback.reportSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
      formSaveFeedback.reportError();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="site-sheet-backdrop" {...backdropDismiss}>
      <div
        className="site-sheet site-sheet-wide site-purchase-form-sheet"
        onClick={(e) => e.stopPropagation()}
        {...formFileDropHandlers}
      >
        <div className="site-sheet-head">
          <div>
            <div className="site-page-kicker">
              {PURCHASE_CATEGORY_LABELS[category]}
            </div>
            <h3>{initial ? "Edit item" : "Add item"}</h3>
          </div>
          <SiteButton type="button" variant="ghost" onClick={onClose}>
            <X size={16} />
          </SiteButton>
        </div>
        <form className="site-sheet-body" onSubmit={onSubmit}>
          <h4 className="site-section-title">Basic information</h4>
          <SiteField label="Item name">
            <SiteInput
              value={form.itemName}
              onChange={(e) =>
                setForm((s) => ({ ...s, itemName: e.target.value }))
              }
              required
            />
          </SiteField>
          <SiteField label="Description">
            <SiteTextarea
              rows={6}
              value={form.description}
              onChange={(e) =>
                setForm((s) => ({ ...s, description: e.target.value }))
              }
              placeholder="Paste product details from Google Sheets or product pages…"
            />
          </SiteField>
          <SiteField label="Location">
            <LocationPicker
              value={form.locations}
              onChange={(locations) => setForm((s) => ({ ...s, locations }))}
              allowCustom={!clientMode}
            />
          </SiteField>
          <SiteField label="Product photos">
            <PhotoField
              existing={form.photos || []}
              coverImageUrl={resolvedCoverImageUrl}
              pending={pending}
              onExistingChange={(photos) => {
                const removed = (form.photos || [])
                  .filter((p) => !photos.some((x) => x.id === p.id))
                  .map((p) => p.id);
                if (removed.length) {
                  setRemovedIds((prev) => [...new Set([...prev, ...removed])]);
                }
                setForm((s) => ({ ...s, photos }));
              }}
              onCoverChange={onFormPhotoCoverChange}
              onPendingChange={(next) => {
                setPending(next);
                if (
                  coverPendingId &&
                  !next.some((p) => p.id === coverPendingId)
                ) {
                  setCoverPendingId(null);
                }
              }}
            />
          </SiteField>

          {isLighting ? (
            <>
              <h4 className="site-section-title">Lighting specifications</h4>
              <div className="site-purchase-lighting-grid">
                <SiteField label="Watt">
                  <SiteInput
                    list="lighting-watt"
                    value={form.lightingSpecifications?.watt || ""}
                    onChange={(e) => setLighting("watt", e.target.value)}
                    placeholder="e.g. 12W"
                  />
                  <datalist id="lighting-watt">
                    <option value="7W" />
                    <option value="12W" />
                    <option value="15W" />
                    <option value="20W" />
                  </datalist>
                </SiteField>
                <SiteField label="Fitting colour">
                  <SiteInput
                    list="lighting-fitting"
                    value={form.lightingSpecifications?.fittingColour || ""}
                    onChange={(e) =>
                      setLighting("fittingColour", e.target.value)
                    }
                    placeholder="e.g. Black"
                  />
                  <datalist id="lighting-fitting">
                    <option value="Black" />
                    <option value="White" />
                    <option value="Gold" />
                    <option value="Silver" />
                  </datalist>
                </SiteField>
                <SiteField label="Colour temperature">
                  <SiteInput
                    list="lighting-ct"
                    value={
                      form.lightingSpecifications?.colourTemperature || ""
                    }
                    onChange={(e) =>
                      setLighting("colourTemperature", e.target.value)
                    }
                    placeholder="e.g. 3000K"
                  />
                  <datalist id="lighting-ct">
                    <option value="2700K" />
                    <option value="3000K" />
                    <option value="4000K" />
                    <option value="6000K" />
                  </datalist>
                </SiteField>
                <SiteField label="Cut-out size">
                  <SiteInput
                    list="lighting-cutout"
                    value={form.lightingSpecifications?.cutOutSize || ""}
                    onChange={(e) => setLighting("cutOutSize", e.target.value)}
                    placeholder="e.g. 65mm"
                  />
                  <datalist id="lighting-cutout">
                    <option value="65mm" />
                    <option value="75mm" />
                    <option value="90mm" />
                  </datalist>
                </SiteField>
              </div>
            </>
          ) : null}

          <h4 className="site-section-title">Purchase information</h4>
          <div className="site-stage-grid">
            <SiteField label="Purchased by">
              <SiteSelect
                value={form.purchaseResponsibility}
                disabled={clientMode}
                onChange={(e) =>
                  setForm((s) => ({
                    ...s,
                    purchaseResponsibility: e.target
                      .value as PurchaseResponsibility,
                  }))
                }
              >
                <option value="STUDIO">Studio</option>
                <option value="OWNER">Owner</option>
              </SiteSelect>
            </SiteField>
            <SiteField label="Status">
              <SiteSelect
                value={form.purchaseStatus}
                onChange={(e) =>
                  setForm((s) => ({
                    ...s,
                    purchaseStatus: e.target.value as PurchaseStatus,
                  }))
                }
              >
                {Object.entries(PURCHASE_STATUS_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </SiteSelect>
            </SiteField>
            <SiteField label="Quantity">
              <SiteInput
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={form.quantity ?? ""}
                onKeyDown={purchaseNumericInputKeyDown}
                onChange={(e) =>
                  setForm((s) => ({
                    ...s,
                    quantity: parseOptionalMoney(e.target.value),
                  }))
                }
              />
            </SiteField>
            <SiteField label="Currency">
              <SiteSelect
                value={form.currency}
                onChange={(e) => {
                  const next = e.target.value as PurchaseCurrency;
                  setForm((s) => ({
                    ...s,
                    currency: next,
                    gstEnabled: next === "SGD" ? false : false,
                  }));
                }}
              >
                <option value="RMB">{PURCHASE_CURRENCY_LABELS.RMB}</option>
                <option value="SGD">{PURCHASE_CURRENCY_LABELS.SGD}</option>
              </SiteSelect>
            </SiteField>
            {isSgd ? (
              <SiteField label="Unit price SGD">
                <SiteInput
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={form.unitPriceSGD ?? ""}
                  onKeyDown={purchaseNumericInputKeyDown}
                  onChange={(e) =>
                    setForm((s) => ({
                      ...s,
                      unitPriceSGD: parseOptionalMoney(e.target.value),
                    }))
                  }
                />
              </SiteField>
            ) : (
              <SiteField label="Unit price RMB">
                <SiteInput
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={form.unitPriceRMB ?? ""}
                  onKeyDown={purchaseNumericInputKeyDown}
                  onChange={(e) =>
                    setForm((s) => ({
                      ...s,
                      unitPriceRMB: parseOptionalMoney(e.target.value),
                    }))
                  }
                />
              </SiteField>
            )}
            {showPrivateCost ? (
              <SiteField label="Cost">
                <SiteInput
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={form.unitCost ?? ""}
                  onKeyDown={purchaseNumericInputKeyDown}
                  onChange={(e) => {
                    setForm((s) => ({
                      ...s,
                      unitCost: parseOptionalMoney(e.target.value),
                    }));
                  }}
                />
              </SiteField>
            ) : null}
            {isSgd ? (
              <SiteField label="GST (9%)">
                <label className="site-purchase-gst-check">
                  <input
                    type="checkbox"
                    className="site-purchase-gst-checkbox"
                    checked={form.gstEnabled === true}
                    onChange={(e) =>
                      setForm((s) => ({
                        ...s,
                        gstEnabled: e.target.checked,
                      }))
                    }
                  />
                  <span>GST (9%)</span>
                </label>
              </SiteField>
            ) : null}
          </div>
          <p className="site-purchase-calc">
            {isSgd ? (
              <>
                Total SGD: <strong>{formatSgd(totals.totalSGD)}</strong>
                {form.gstEnabled ? (
                  <>
                    {" · "}
                    GST:{" "}
                    <strong>
                      {formatSgd(totals.publicGstAmount ?? 0)}
                    </strong>
                  </>
                ) : null}
                {" · "}
                Total RMB: <strong>—</strong>
              </>
            ) : (
              <>
                Total RMB: <strong>{formatRmb(totals.totalRMB)}</strong>
                {" · "}
                Total SGD: <strong>{formatSgd(totals.totalSGD)}</strong>
              </>
            )}
            {isSgd ? null : (
              <>
                {" · "}
                Rate {rate}
              </>
            )}
            {showPrivateCost ? (
              <>
                {isLighting ? (
                  <>
                    {" · "}
                    Total Cost RMB:{" "}
                    <strong>
                      {formCostTotals
                        ? formatRmb(formCostTotals.totalCostRmb)
                        : "—"}
                    </strong>
                  </>
                ) : null}
                {isSgd && formCostTotals ? (
                  <>
                    {" · "}
                    GST: <strong>{formatSgd(formCostTotals.gstAmount)}</strong>
                  </>
                ) : null}
                {" · "}
                Total Cost SGD:{" "}
                <strong>
                  {formCostTotals
                    ? formatSgd(formCostTotals.totalCostSgd)
                    : "—"}
                </strong>
              </>
            ) : null}
          </p>
          <SiteField label="Action">
            <SiteInput
              value={form.action || ""}
              onChange={(e) =>
                setForm((s) => ({ ...s, action: e.target.value }))
              }
              placeholder="e.g. Owner to confirm colour"
            />
          </SiteField>

          {error ? (
            <p style={{ color: "var(--site-danger)", fontSize: 13 }}>{error}</p>
          ) : null}
          <div className="sl-save-toolbar-host">
            {initial ? (
              <SiteSaveButton
                type="submit"
                state={busy ? "saving" : "dirty"}
                feedback={formSaveFeedback}
              />
            ) : (
              <SiteButton type="submit" variant="accent" disabled={busy}>
                {busy ? "Saving…" : "Add item"}
              </SiteButton>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

function PurchaseDetailField({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className ?? "site-purchase-detail-field"}>
      <div className="site-purchase-detail-label">{label}</div>
      <div className="site-purchase-detail-value">{children}</div>
    </div>
  );
}

function PurchaseGallery({
  item,
  user,
  canManage,
  showPrivateCost,
  projectId,
  workspaceId,
  rate,
  onClose,
  onChanged,
}: {
  item: PurchaseItem;
  user?: PurchaseActor | null;
  canManage: boolean;
  showPrivateCost: boolean;
  projectId: string;
  /** The selected Project's actual workspaceId — never the caller's
   *  defaultWorkspaceId, which would be wrong for a shared cross-workspace
   *  Project. Every write below passes this through explicitly. */
  workspaceId: string;
  rate: number;
  onClose: () => void;
  onChanged: () => void | Promise<void>;
}) {
  const canEdit = canManage;
  const [index, setIndex] = useState(0);
  const photos = item.photos;
  const fileRef = useRef<HTMLInputElement>(null);
  const isSgd = item.currency === "SGD";
  const live = calcPurchaseTotals({
    currency: item.currency,
    quantity: item.quantity,
    unitPriceRMB: item.unitPriceRMB,
    unitPriceSGD: item.unitPriceSGD,
    rmbToSgdRate: rate,
    gstEnabled: item.gstEnabled,
  });
  const costBreakdown = showPrivateCost
    ? resolvePurchaseCostBreakdown(item, rate)
    : null;
  const showRmbCost = purchaseCategoryShowsRmbColumns(item.category);
  const specs = item.lightingSpecifications;
  const locationText = item.locations.length
    ? item.locations.join(" / ")
    : "—";
  const descriptionText = item.description.trim() || "—";

  useEffect(() => {
    setIndex(0);
  }, [item.id]);

  useEffect(() => {
    if (index >= photos.length && photos.length) {
      setIndex(Math.max(0, photos.length - 1));
    }
  }, [photos.length, index]);

  const uploadDetailPhotoFiles = useCallback(
    async (files: FileList | File[]) => {
      const imageFiles = imageFilesFromFileList(files);
      if (!imageFiles.length || !canEdit || !user) return;
      await uploadPurchasePhotos(
        projectId,
        item.id,
        imageFiles,
        user,
        rate,
        undefined,
        workspaceId,
      );
      await onChanged();
    },
    [
      canEdit,
      item.id,
      onChanged,
      projectId,
      rate,
      user,
      workspaceId,
    ],
  );

  const detailMediaDropHandlers = useMemo(
    () =>
      bindExternalFileDrop((picked) => {
        void uploadDetailPhotoFiles(picked);
      }),
    [uploadDetailPhotoFiles],
  );
  const backdropDismiss = useBackdropPointerDismiss(onClose);

  return (
    <div className="site-sheet-backdrop" {...backdropDismiss}>
      <div
        className="site-sheet site-sheet-purchase-detail"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="site-sheet-head site-purchase-detail-head">
          <h3 className="site-purchase-detail-title">{item.itemName}</h3>
          <SiteButton
            type="button"
            variant="ghost"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} /> Close
          </SiteButton>
        </div>
        <div className="site-sheet-body site-purchase-detail-body">
          <div
            className="site-purchase-detail-media"
            {...(canEdit && user ? detailMediaDropHandlers : {})}
          >
            {photos.length ? (
              <>
                <div className="site-purchase-detail-hero">
                  {photos[index]?.storagePath &&
                  photos[index].storagePath !== "demo" ? (
                    <SecureStorageImage
                      storagePath={photos[index].storagePath}
                      fallbackUrl={photos[index].url}
                      variant="original"
                      alt=""
                      className="site-purchase-gallery-main"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={photos[index]?.url}
                      alt=""
                      className="site-purchase-gallery-main"
                    />
                  )}
                </div>
                <div className="site-purchase-gallery-thumbs">
                  {photos.map((p, i) => (
                    <button
                      key={p.id}
                      type="button"
                      data-active={i === index}
                      onClick={() => setIndex(i)}
                    >
                      {p.storagePath && p.storagePath !== "demo" ? (
                        <SecureStorageImage
                          storagePath={p.storagePath}
                          thumbnailPath={p.thumbnailPath}
                          fallbackUrl={p.thumbnailUrl || p.url}
                          variant="thumb"
                          alt=""
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.url} alt="" />
                      )}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="site-purchase-detail-hero site-purchase-detail-hero--empty">
                <p className="site-3d-empty">No photos yet.</p>
              </div>
            )}
          </div>
          {canEdit && user ? (
            <div
              className="site-purchase-gallery-actions"
              data-purchase-row-ignore
            >
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                multiple
                hidden
                onChange={async (e) => {
                  await uploadDetailPhotoFiles(e.target.files || []);
                  e.target.value = "";
                }}
              />
              <SiteButton
                type="button"
                variant="soft"
                onClick={() => fileRef.current?.click()}
              >
                <ImagePlus size={16} /> Upload photos
              </SiteButton>
              {photos[index] ? (
                <>
                  <SiteButton
                    type="button"
                    variant="ghost"
                    onClick={async () => {
                      await updatePurchase(
                        projectId,
                        item.id,
                        { coverImageUrl: photos[index].url },
                        user,
                        rate,
                        workspaceId,
                      );
                      await onChanged();
                    }}
                  >
                    Set as cover
                  </SiteButton>
                  <SiteButton
                    type="button"
                    variant="ghost"
                    onClick={async () => {
                      await removePurchasePhoto(
                        projectId,
                        item.id,
                        photos[index].id,
                        user,
                        rate,
                        workspaceId,
                      );
                      setIndex(0);
                      await onChanged();
                    }}
                  >
                    Remove photo
                  </SiteButton>
                  {index > 0 ? (
                    <SiteButton
                      type="button"
                      variant="ghost"
                      onClick={async () => {
                        const next = [...photos];
                        const [row] = next.splice(index, 1);
                        next.splice(index - 1, 0, row);
                        await updatePurchase(
                          projectId,
                          item.id,
                          { photos: next },
                          user,
                          rate,
                          workspaceId,
                        );
                        setIndex(index - 1);
                        await onChanged();
                      }}
                    >
                      Move left
                    </SiteButton>
                  ) : null}
                  {index < photos.length - 1 ? (
                    <SiteButton
                      type="button"
                      variant="ghost"
                      onClick={async () => {
                        const next = [...photos];
                        const [row] = next.splice(index, 1);
                        next.splice(index + 1, 0, row);
                        await updatePurchase(
                          projectId,
                          item.id,
                          { photos: next },
                          user,
                          rate,
                          workspaceId,
                        );
                        setIndex(index + 1);
                        await onChanged();
                      }}
                    >
                      Move right
                    </SiteButton>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}

          <div className="site-purchase-detail-info">
            <div className="site-purchase-detail-grid site-purchase-detail-row-desc">
              <PurchaseDetailField label="Description" className="site-purchase-detail-field site-purchase-detail-field--wide">
                <span className="site-purchase-detail-wrap">{descriptionText}</span>
              </PurchaseDetailField>
              <PurchaseDetailField label="Location" className="site-purchase-detail-field site-purchase-detail-field--wide">
                <span className="site-purchase-detail-wrap">{locationText}</span>
              </PurchaseDetailField>
            </div>

            <div className="site-purchase-detail-grid site-purchase-detail-row-specs">
              {item.category === "LIGHTING" ? (
                <>
                  <PurchaseDetailField label="Watt">
                    {(specs?.watt || "").trim() || "—"}
                  </PurchaseDetailField>
                  <PurchaseDetailField label="Fitting colour">
                    {(specs?.fittingColour || "").trim() || "—"}
                  </PurchaseDetailField>
                  <PurchaseDetailField label="Colour temperature">
                    {(specs?.colourTemperature || "").trim() || "—"}
                  </PurchaseDetailField>
                  <PurchaseDetailField label="Cut-out size">
                    {(specs?.cutOutSize || "").trim() || "—"}
                  </PurchaseDetailField>
                </>
              ) : (
                <>
                  <PurchaseDetailField label="Specifications" className="site-purchase-detail-field site-purchase-detail-field--span">
                    <span className="site-purchase-muted">
                      No additional specifications for{" "}
                      {PURCHASE_CATEGORY_LABELS[item.category].toLowerCase()}.
                    </span>
                  </PurchaseDetailField>
                </>
              )}
            </div>

            <div className="site-purchase-detail-grid site-purchase-detail-row-meta">
              <PurchaseDetailField label="Purchased by">
                {PURCHASE_RESPONSIBILITY_LABELS[item.purchaseResponsibility]}
              </PurchaseDetailField>
              <PurchaseDetailField label="Quantity">
                {item.quantity}
              </PurchaseDetailField>
              <PurchaseDetailField label="Unit price">
                {isSgd
                  ? formatSgd(item.unitPriceSGD)
                  : formatRmb(item.unitPriceRMB)}
                {item.currency === "SGD" ? (
                  <span className="site-purchase-muted">
                    {" "}
                    ({PURCHASE_CURRENCY_LABELS.SGD})
                  </span>
                ) : null}
              </PurchaseDetailField>
              <PurchaseDetailField label="Status">
                <span
                  className="site-purchase-status"
                  data-status={item.purchaseStatus}
                >
                  {PURCHASE_STATUS_LABELS[item.purchaseStatus]}
                </span>
              </PurchaseDetailField>
            </div>

            <div
              className={[
                "site-purchase-detail-grid",
                "site-purchase-detail-row-finance",
                showPrivateCost ? "is-with-cost" : "",
              ].join(" ")}
            >
              {showRmbCost ? (
                <PurchaseDetailField label="Total RMB">
                  {isSgd ? "—" : formatRmb(live.totalRMB)}
                </PurchaseDetailField>
              ) : null}
              <PurchaseDetailField label="Total SGD">
                {formatSgd(live.totalSGD)}
              </PurchaseDetailField>
              {showPrivateCost ? (
                <>
                  <PurchaseDetailField label="Unit cost">
                    {costBreakdown ? formatRmb(item.unitCost as number) : "—"}
                  </PurchaseDetailField>
                  <PurchaseDetailField label="GST">
                    {!costBreakdown || !isSgd
                      ? "—"
                      : formatSgd(costBreakdown.gstAmount)}
                  </PurchaseDetailField>
                  {showRmbCost ? (
                    <PurchaseDetailField label="Total cost RMB">
                      {costBreakdown
                        ? formatRmb(costBreakdown.totalCostRmb)
                        : "—"}
                    </PurchaseDetailField>
                  ) : null}
                  <PurchaseDetailField label="Total cost SGD">
                    {costBreakdown
                      ? formatSgd(costBreakdown.totalCostSgd)
                      : "—"}
                  </PurchaseDetailField>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
