import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
  uploadBytesResumable,
} from "firebase/storage";
import { getFirebaseDb, getFirebaseStorage } from "../firebase";
import { AUTH_BYPASS } from "../demo";
import { COMPANY_ID } from "../constants";
import {
  compressImageFile,
  createImageThumbnail,
} from "../image-compress";
import {
  calcPurchaseTotals,
  PURCHASE_GST_RATE,
  roundMoney,
} from "../money";
import {
  PURCHASE_EXPENSE_PRIVATE_ANCHOR_ID,
  purchasePrivateCostPath,
  purchasesPath,
  requireTenantId,
  storagePurchasePhotoPath,
  thumbnailStoragePath,
} from "../paths";
import type {
  LightingSpecifications,
  PurchaseCategory,
  PurchaseCurrency,
  PurchaseItem,
  PurchasePhoto,
  PurchaseResponsibility,
  PurchaseStatus,
} from "../types";
import { DEFAULT_RMB_TO_SGD_RATE } from "../types";

/**
 * Project-scoped Purchase actor. Never the raw legacy users/{uid}.role —
 * callers (PurchasesPanel) derive these two booleans from the resolved
 * Project access (creator / EDITOR-preset colleague / Client member) so
 * this service never re-interprets a global role. Firestore Rules
 * independently re-enforce every write regardless of what this layer does.
 */
export type PurchaseActor = {
  uid: string;
  displayName: string;
  /** Creator or colleague with editPurchases — delete, duplicate, private cost. */
  canManageAll: boolean;
  /** Assigned Client member — may edit public purchase fields on the Project. */
  isClient: boolean;
};

export function canEditPurchase(actor: PurchaseActor | null | undefined) {
  if (!actor) return false;
  return actor.canManageAll || actor.isClient;
}

function actorDisplayName(actor: PurchaseActor) {
  const name = actor.displayName?.trim();
  return name || actor.uid;
}

/** Workspace is always the Project's own workspaceId — never a fallback to
 *  the caller's defaultWorkspaceId/companyId profile fields, which would be
 *  wrong for a Project shared cross-workspace. */
function purchaseWorkspace(workspaceId?: string) {
  return requireTenantId(workspaceId);
}

export type PurchaseInput = {
  category: PurchaseCategory;
  itemName: string;
  description: string;
  locations: string[];
  lightingSpecifications?: LightingSpecifications;
  coverImageUrl?: string;
  photos?: PurchasePhoto[];
  purchaseResponsibility: PurchaseResponsibility;
  currency: PurchaseCurrency;
  quantity: number;
  unitPriceRMB: number;
  unitPriceSGD: number;
  purchaseStatus: PurchaseStatus;
  action?: string;
  /**
   * Private unit cost in RMB.
   * `null` clears an existing private cost; omit to leave unchanged on update.
   */
  unitCost?: number | null;
  /** SGD items only; stored in private/cost with unitCost. */
  gstEnabled?: boolean;
};

export type PurchasePrivateCost = {
  /** Unit cost in RMB. */
  unitCost: number;
  /** totalCost RMB = quantity × unitCost (stored for convenience). */
  totalCost: number;
  /** @deprecated Legacy only — GST state lives on public purchase doc. */
  gstEnabled?: boolean;
  updatedAt: string;
  updatedBy: string;
};

export { PURCHASE_GST_RATE };

export function purchaseCategoryShowsRmbColumns(category: PurchaseCategory) {
  return category === "LIGHTING";
}

/** totalCost RMB = quantity × unitCost (RMB). */
export function calcPurchaseTotalCost(quantity: number, unitCost: number) {
  return roundMoney(Math.max(0, quantity) * Math.max(0, unitCost));
}

/** Derive Total Cost SGD from RMB total and the current RMB→SGD rate. */
export function calcPurchaseTotalCostSgd(
  totalCostRmb: number,
  rmbToSgdRate: number,
) {
  return roundMoney(
    Math.max(0, totalCostRmb) * Math.max(0, rmbToSgdRate),
  );
}

/** Resolve live RMB/SGD private cost totals for one item (null if cost unset). */
export function resolvePurchaseCostTotals(
  item: Pick<PurchaseItem, "quantity" | "unitCost">,
  rmbToSgdRate: number,
): { totalCostRmb: number; totalCostSgd: number } | null {
  if (item.unitCost == null || !Number.isFinite(item.unitCost)) return null;
  const totalCostRmb = calcPurchaseTotalCost(item.quantity, item.unitCost);
  return {
    totalCostRmb,
    totalCostSgd: calcPurchaseTotalCostSgd(totalCostRmb, rmbToSgdRate),
  };
}

export type PurchaseCostBreakdown = {
  totalCostRmb: number;
  baseCostSgd: number;
  gstAmount: number;
  totalCostSgd: number;
};

/** Private procurement cost incl. optional 9% GST for SGD-currency items only. */
export function resolvePurchaseCostBreakdown(
  item: Pick<
    PurchaseItem,
    "quantity" | "unitCost" | "currency" | "gstEnabled"
  >,
  rmbToSgdRate: number,
): PurchaseCostBreakdown | null {
  const base = resolvePurchaseCostTotals(item, rmbToSgdRate);
  if (!base) return null;
  const gstOn =
    item.currency === "SGD" && item.gstEnabled === true;
  const gstAmount = gstOn
    ? roundMoney(base.totalCostSgd * PURCHASE_GST_RATE)
    : 0;
  return {
    totalCostRmb: base.totalCostRmb,
    baseCostSgd: base.totalCostSgd,
    gstAmount,
    totalCostSgd: roundMoney(base.totalCostSgd + gstAmount),
  };
}

export function resolvePublicGstEnabled(
  item: Pick<PurchaseItem, "currency" | "gstEnabled">,
): boolean {
  return item.currency === "SGD" && item.gstEnabled === true;
}

/** Private cost is visible/editable only to creator/EDITOR (canManageAll). */
export function canViewPrivatePurchaseCost(
  actor: PurchaseActor | null | undefined,
) {
  return actor?.canManageAll === true;
}

let demoPurchases: PurchaseItem[] = [
  {
    id: "pur-bw-1",
    projectId: "demo-berwick",
    companyId: COMPANY_ID,
    category: "LIGHTING",
    itemName: "Wall wash downlight",
    description: "Living / Dining\nRecessed wash light for ceiling",
    locations: ["Living Room", "Dining Room"],
    lightingSpecifications: {
      watt: "12W",
      fittingColour: "Black",
      colourTemperature: "3000K",
      cutOutSize: "75mm",
    },
    coverImageUrl:
      "https://images.unsplash.com/photo-1524484485614-1ffe1103bc6c?w=400&q=80",
    photos: [
      {
        id: "pp1",
        url: "https://images.unsplash.com/photo-1524484485614-1ffe1103bc6c?w=800&q=80",
        storagePath: "demo",
        fileName: "light.jpg",
        sizeBytes: 0,
      },
    ],
    purchaseResponsibility: "STUDIO",
    currency: "RMB",
    quantity: 20,
    unitPriceRMB: 150,
    unitPriceSGD: 0,
    totalRMB: 3000,
    totalSGD: 570,
    purchaseStatus: "TO_PURCHASE",
    action: "Confirm quantity with electrician",
    createdBy: "demo-admin",
    updatedBy: "demo-admin",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
  },
  {
    id: "pur-bw-2",
    projectId: "demo-berwick",
    companyId: COMPANY_ID,
    category: "BATHROOM_SANITARY",
    itemName: "Basin mixer",
    description: "Master Bathroom\nBrushed nickel finish\nHot and cold",
    locations: ["Master Bathroom"],
    coverImageUrl: "",
    photos: [],
    purchaseResponsibility: "OWNER",
    currency: "RMB",
    quantity: 2,
    unitPriceRMB: 1650,
    unitPriceSGD: 0,
    totalRMB: 3300,
    totalSGD: 627,
    purchaseStatus: "TO_CONFIRM",
    action: "Owner to confirm colour",
    createdBy: "demo-admin",
    updatedBy: "demo-admin",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
  },
  {
    id: "pur-bw-3",
    projectId: "demo-berwick",
    companyId: COMPANY_ID,
    category: "KITCHEN_APPLIANCES",
    itemName: "Built-in oven",
    description: "Dry Kitchen\n60cm oven\nBlack glass",
    locations: ["Dry Kitchen"],
    coverImageUrl: "",
    photos: [],
    purchaseResponsibility: "STUDIO",
    currency: "RMB",
    quantity: 1,
    unitPriceRMB: 4200,
    unitPriceSGD: 0,
    totalRMB: 4200,
    totalSGD: 798,
    purchaseStatus: "TO_PURCHASE",
    action: "Thomas to purchase",
    createdBy: "demo-admin",
    updatedBy: "demo-admin",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
  },
];

const demoRates: Record<string, number> = {
  "demo-berwick": DEFAULT_RMB_TO_SGD_RATE,
};

/** Demo-only private cost store keyed by purchaseId. */
let demoPrivateCosts: Record<string, PurchasePrivateCost> = {};

function mapPrivateCostData(
  data: Record<string, unknown> | undefined,
): PurchasePrivateCost | null {
  if (!data) return null;
  const unitCost = Number(data.unitCost);
  if (!Number.isFinite(unitCost)) return null;
  const totalCost = Number(data.totalCost);
  return {
    unitCost: roundMoney(Math.max(0, unitCost)),
    totalCost: Number.isFinite(totalCost)
      ? roundMoney(Math.max(0, totalCost))
      : calcPurchaseTotalCost(0, unitCost),
    gstEnabled: data.gstEnabled === true,
    updatedAt: serializePurchaseTimestamp(data.updatedAt) || nowIso(),
    updatedBy: String(data.updatedBy || ""),
  };
}

async function readPrivateCost(
  projectId: string,
  purchaseId: string,
  workspaceId: string,
): Promise<PurchasePrivateCost | null> {
  if (AUTH_BYPASS) {
    return demoPrivateCosts[purchaseId] || null;
  }
  try {
    const snap = await getDoc(
      doc(
        getFirebaseDb(),
        purchasePrivateCostPath(projectId, purchaseId, workspaceId),
      ),
    );
    if (!snap.exists()) return null;
    return mapPrivateCostData(snap.data() as Record<string, unknown>);
  } catch {
    // Missing private/cost rules (or no permission) must not block the
    // public purchases list — treat as "no cost entered".
    return null;
  }
}

async function writePrivateCost(
  projectId: string,
  purchaseId: string,
  workspaceId: string,
  unitCost: number,
  quantity: number,
  actorUid: string,
): Promise<PurchasePrivateCost> {
  const payload: PurchasePrivateCost = {
    unitCost: roundMoney(Math.max(0, unitCost)),
    totalCost: calcPurchaseTotalCost(quantity, unitCost),
    updatedAt: nowIso(),
    updatedBy: actorUid,
  };
  if (AUTH_BYPASS) {
    demoPrivateCosts[purchaseId] = payload;
    return payload;
  }
  await setDoc(
    doc(
      getFirebaseDb(),
      purchasePrivateCostPath(projectId, purchaseId, workspaceId),
    ),
    {
      unitCost: payload.unitCost,
      totalCost: payload.totalCost,
      updatedBy: actorUid,
      updatedAt: serverTimestamp(),
    },
  );
  return payload;
}

async function deletePrivateCost(
  projectId: string,
  purchaseId: string,
  workspaceId: string,
) {
  if (AUTH_BYPASS) {
    delete demoPrivateCosts[purchaseId];
    return;
  }
  try {
    await deleteDoc(
      doc(
        getFirebaseDb(),
        purchasePrivateCostPath(projectId, purchaseId, workspaceId),
      ),
    );
  } catch {
    /* missing doc is fine */
  }
}

function mergePrivateCost(
  item: PurchaseItem,
  cost: PurchasePrivateCost | null,
): PurchaseItem {
  if (!cost) {
    const { unitCost: _u, totalCost: _t, ...rest } = item;
    void _u;
    void _t;
    return rest;
  }
  return {
    ...item,
    unitCost: cost.unitCost,
    totalCost: cost.totalCost,
  };
}

async function promoteLegacyPrivateGstToPublic(
  projectId: string,
  purchaseId: string,
  ws: string,
  rawPublic: Record<string, unknown>,
  item: PurchaseItem,
  privateCost: PurchasePrivateCost | null,
  rmbToSgdRate: number,
): Promise<PurchaseItem> {
  if (item.currency !== "SGD") return item;
  if (Object.prototype.hasOwnProperty.call(rawPublic, "gstEnabled")) {
    return item;
  }
  if (!privateCost?.gstEnabled) return item;
  const totals = calcPurchaseTotals({
    currency: item.currency,
    quantity: item.quantity,
    unitPriceRMB: item.unitPriceRMB,
    unitPriceSGD: item.unitPriceSGD,
    rmbToSgdRate,
    gstEnabled: true,
  });
  if (AUTH_BYPASS) {
    demoPurchases = demoPurchases.map((p) =>
      p.id === purchaseId
        ? { ...p, gstEnabled: true, totalSGD: totals.totalSGD }
        : p,
    );
    return { ...item, gstEnabled: true, totalSGD: totals.totalSGD };
  }
  await updateDoc(doc(getFirebaseDb(), purchasesPath(projectId, ws), purchaseId), {
    gstEnabled: true,
    totalSGD: totals.totalSGD,
  });
  return { ...item, gstEnabled: true, totalSGD: totals.totalSGD };
}

/** Normalize Firestore Timestamp / ISO string for ordering & display. */
function serializePurchaseTimestamp(value: unknown): string {
  if (value == null || value === "") return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    const v = value as { toDate?: () => Date; seconds?: number };
    if (typeof v.toDate === "function") {
      try {
        return v.toDate().toISOString();
      } catch {
        return "";
      }
    }
    if (typeof v.seconds === "number") {
      return new Date(v.seconds * 1000).toISOString();
    }
  }
  return "";
}

/** Oldest first; missing createdAt stays ahead of dated rows; id tie-break. */
function sortPurchasesOldestFirst(items: PurchaseItem[]): PurchaseItem[] {
  return [...items].sort((a, b) => {
    const aKey = a.createdAt || "";
    const bKey = b.createdAt || "";
    if (aKey !== bKey) {
      if (!aKey) return -1;
      if (!bKey) return 1;
      return aKey < bKey ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });
}

function nowIso() {
  return new Date().toISOString();
}

function normalizeCategory(raw: unknown): PurchaseCategory {
  const value = String(raw || "").trim();
  if (
    value === "LIGHTING" ||
    value === "KITCHEN_APPLIANCES" ||
    value === "BATHROOM_SANITARY" ||
    value === "FURNITURE"
  ) {
    return value;
  }
  const lower = value.toLowerCase();
  if (lower.includes("furniture")) return "FURNITURE";
  if (lower.includes("kitchen") || lower.includes("appliance")) {
    return "KITCHEN_APPLIANCES";
  }
  if (
    lower.includes("bath") ||
    lower.includes("sanitary") ||
    lower.includes("toilet")
  ) {
    return "BATHROOM_SANITARY";
  }
  if (lower.includes("light")) return "LIGHTING";
  return "LIGHTING";
}

function normalizeStatus(raw: unknown): PurchaseStatus {
  const value = String(raw || "TO_CONFIRM");
  if (value === "CONFIRMED") return "TO_CONFIRM";
  if (
    value === "TO_CONFIRM" ||
    value === "TO_PURCHASE" ||
    value === "PURCHASED" ||
    value === "CANCELLED"
  ) {
    return value;
  }
  return "TO_CONFIRM";
}

function specsToDescription(specs: Record<string, unknown> | undefined) {
  if (!specs || typeof specs !== "object") return "";
  const parts = [
    specs.cutOutSize ? `Cut-out ${specs.cutOutSize}` : "",
    specs.wattage,
    specs.beamAngle,
    specs.dimensions,
    specs.material,
    specs.finishColour,
    specs.colourTemperature,
    specs.additionalDetails,
  ]
    .map((p) => String(p || "").trim())
    .filter(Boolean);
  return parts.join("\n");
}

function normalizeLightingSpecs(
  category: PurchaseCategory,
  data: Record<string, unknown>,
): LightingSpecifications | undefined {
  if (category !== "LIGHTING") return undefined;
  const direct = data.lightingSpecifications as
    | Record<string, unknown>
    | undefined;
  const legacy = data.specifications as Record<string, unknown> | undefined;
  const source = direct || legacy || {};
  const specs: LightingSpecifications = {
    watt: String(source.watt ?? source.wattage ?? "").trim(),
    fittingColour: String(
      source.fittingColour ?? source.finishColour ?? "",
    ).trim(),
    colourTemperature: String(source.colourTemperature ?? "").trim(),
    cutOutSize: String(source.cutOutSize ?? "").trim(),
  };
  const hasAny = Object.values(specs).some(Boolean);
  return hasAny ? specs : { watt: "", fittingColour: "", colourTemperature: "", cutOutSize: "" };
}

/** Compatibility layer for older purchase documents. */
export function mapPurchase(
  id: string,
  data: Record<string, unknown>,
  rmbToSgdRate = DEFAULT_RMB_TO_SGD_RATE,
): PurchaseItem {
  const category = normalizeCategory(data.category);
  const legacySpecs = data.specifications as Record<string, unknown> | undefined;
  const hasLightingObject = Boolean(data.lightingSpecifications);
  const description =
    String(data.description || "").trim() ||
    (!hasLightingObject ? specsToDescription(legacySpecs) : "");

  let locations: string[] = [];
  if (Array.isArray(data.locations)) {
    locations = data.locations.map((l) => String(l).trim()).filter(Boolean);
  } else if (data.room) {
    locations = [String(data.room).trim()].filter(Boolean);
  }
  locations = locations.map((loc) => {
    if (loc === "Junior Master bedroom") return "Junior Master Bedroom";
    if (/^Bedroom\s+([2-6])$/i.test(loc)) {
      return loc.replace(/^Bedroom/i, "Room");
    }
    return loc;
  });

  const photos: PurchasePhoto[] = Array.isArray(data.photos)
    ? (data.photos as PurchasePhoto[])
    : Array.isArray(data.photoUrls)
      ? (data.photoUrls as string[]).map((url, i) => ({
          id: `legacy-${i}`,
          url,
          storagePath: "",
          fileName: `photo-${i + 1}`,
          sizeBytes: 0,
        }))
      : [];

  // Pre-currency-selector records have no `currency` field — treat as RMB
  // for backward compatibility, per existing unitPriceRMB semantics.
  const currency: PurchaseCurrency = data.currency === "SGD" ? "SGD" : "RMB";
  const quantity = Number(data.quantity) || 0;
  const unitPriceRMB = Number(data.unitPriceRMB ?? data.unitPrice ?? 0);
  const unitPriceSGD = Number(data.unitPriceSGD ?? 0);
  const gstEnabled = currency === "SGD" && data.gstEnabled === true;
  const totals = calcPurchaseTotals({
    currency,
    quantity,
    unitPriceRMB,
    unitPriceSGD,
    rmbToSgdRate,
    gstEnabled,
  });

  return {
    id,
    projectId: String(data.projectId || ""),
    companyId: String(data.companyId || COMPANY_ID),
    category,
    itemName: String(data.itemName || ""),
    description,
    locations,
    lightingSpecifications: normalizeLightingSpecs(category, data),
    coverImageUrl: String(data.coverImageUrl || photos[0]?.url || ""),
    photos,
    purchaseResponsibility:
      (data.purchaseResponsibility as PurchaseResponsibility) || "STUDIO",
    currency: totals.currency,
    quantity: totals.quantity,
    unitPriceRMB: totals.unitPriceRMB,
    unitPriceSGD: totals.unitPriceSGD,
    totalRMB: totals.totalRMB,
    totalSGD: totals.totalSGD,
    gstEnabled,
    purchaseStatus: normalizeStatus(data.purchaseStatus),
    action: String(data.action || ""),
    createdBy: String(data.createdBy || ""),
    createdByName: data.createdByName ? String(data.createdByName) : "",
    updatedBy: data.updatedBy ? String(data.updatedBy) : "",
    updatedByName: data.updatedByName ? String(data.updatedByName) : "",
    createdAt: serializePurchaseTimestamp(data.createdAt),
    updatedAt: data.updatedBy
      ? serializePurchaseTimestamp(data.updatedAt)
      : "",
  };
}

function purchasePhotosSignature(photos: PurchasePhoto[]) {
  return JSON.stringify(
    photos.map((p) => ({
      id: p.id,
      url: p.url,
      storagePath: p.storagePath,
    })),
  );
}

function hasPublicPurchaseChanges(
  existing: PurchaseItem,
  payload: Record<string, unknown>,
) {
  for (const [key, value] of Object.entries(payload)) {
    const prev = (existing as unknown as Record<string, unknown>)[key];
    if (key === "photos") {
      if (
        purchasePhotosSignature(prev as PurchasePhoto[]) !==
        purchasePhotosSignature(value as PurchasePhoto[])
      ) {
        return true;
      }
      continue;
    }
    if (key === "locations") {
      if (JSON.stringify(prev) !== JSON.stringify(value)) return true;
      continue;
    }
    if (key === "lightingSpecifications") {
      if (JSON.stringify(prev ?? {}) !== JSON.stringify(value ?? {})) return true;
      continue;
    }
    if (prev !== value) return true;
  }
  return false;
}

/**
 * Internal write-path guard only — driven entirely by the Project-scoped
 * PurchaseActor (see above), never the legacy users/{uid}.role. Firestore
 * Rules independently re-enforce every write regardless.
 */
export function canManagePurchase(
  actor: PurchaseActor | null | undefined,
  _item?: Pick<PurchaseItem, "purchaseResponsibility">,
) {
  return actor?.canManageAll === true;
}

export function canManagePurchasePhotos(
  actor: PurchaseActor | null | undefined,
  _item?: Pick<PurchaseItem, "purchaseResponsibility">,
) {
  return canEditPurchase(actor);
}

export function canViewPurchase(
  actor: PurchaseActor | null | undefined,
  _item?: Pick<PurchaseItem, "purchaseResponsibility">,
) {
  // Clients may view all purchase records; private cost is gated separately
  // (Rules + includePrivateCost). Colleagues/creator likewise may view.
  if (!actor) return false;
  return true;
}

export function getProjectRmbRate(
  projectId: string,
  projectRate?: number | null,
) {
  if (projectRate && projectRate > 0) return roundMoney(projectRate, 6);
  if (AUTH_BYPASS && demoRates[projectId]) return demoRates[projectId];
  return DEFAULT_RMB_TO_SGD_RATE;
}

export async function listPurchases(
  projectId: string,
  options?: {
    category?: PurchaseCategory;
    rmbToSgdRate?: number;
    workspaceId?: string;
    clientOnly?: boolean;
    /** When true, merge private/cost for creator/EDITOR callers only. */
    includePrivateCost?: boolean;
  },
) {
  const rate = getProjectRmbRate(projectId, options?.rmbToSgdRate);
  const ws = purchaseWorkspace(options?.workspaceId);
  let items: PurchaseItem[];

  if (AUTH_BYPASS) {
    items = demoPurchases
      .filter((p) => p.projectId === projectId)
      .map((p) =>
        mapPurchase(p.id, p as unknown as Record<string, unknown>, rate),
      );
  } else {
    const purchasesRef = collection(
      getFirebaseDb(),
      purchasesPath(projectId, ws),
    );
    // Clients and colleagues use the same public purchase list. Private cost
    // is never part of this query — only merged when includePrivateCost is set
    // (creator/EDITOR). clientOnly is kept for call-site compatibility and
    // does not filter purchaseResponsibility.
    const snap = await getDocs(query(purchasesRef, orderBy("createdAt", "asc")));
    const docs = snap.docs;
    if (options?.includePrivateCost) {
      items = await Promise.all(
        docs.map(async (d) => {
          const raw = d.data() as Record<string, unknown>;
          let item = mapPurchase(d.id, raw, rate);
          const cost = await readPrivateCost(projectId, d.id, ws);
          item = mergePrivateCost(item, cost);
          item = await promoteLegacyPrivateGstToPublic(
            projectId,
            d.id,
            ws,
            raw,
            item,
            cost,
            rate,
          );
          return item;
        }),
      );
    } else {
      items = docs.map((d) => mapPurchase(d.id, d.data(), rate));
    }
  }
  items = items.filter((p) => p.id !== PURCHASE_EXPENSE_PRIVATE_ANCHOR_ID);
  if (options?.category) {
    items = items.filter((p) => p.category === options.category);
  }
  // Oldest → newest within the result set. Demo path has no Firestore orderBy;
  // also stabilizes legacy rows that share / lack createdAt via id tie-break.
  items = sortPurchasesOldestFirst(items);

  if (options?.includePrivateCost && AUTH_BYPASS) {
    items = await Promise.all(
      items.map(async (item) => {
        const cost = await readPrivateCost(projectId, item.id, ws);
        let merged = mergePrivateCost(item, cost);
        merged = await promoteLegacyPrivateGstToPublic(
          projectId,
          item.id,
          ws,
          item as unknown as Record<string, unknown>,
          merged,
          cost,
          rate,
        );
        return merged;
      }),
    );
  }

  return items;
}

export async function createPurchase(
  projectId: string,
  input: PurchaseInput,
  actor: PurchaseActor,
  rmbToSgdRate = DEFAULT_RMB_TO_SGD_RATE,
  workspaceId?: string,
) {
  if (!canEditPurchase(actor)) {
    throw new Error("You do not have permission to create purchase items.");
  }

  const ws = purchaseWorkspace(workspaceId);
  const gstEnabled =
    input.currency === "SGD" && input.gstEnabled === true;
  const totals = calcPurchaseTotals({
    currency: input.currency,
    quantity: input.quantity,
    unitPriceRMB: input.unitPriceRMB,
    unitPriceSGD: input.unitPriceSGD,
    rmbToSgdRate,
    gstEnabled,
  });
  const now = nowIso();
  const photos = input.photos || [];
  const category = input.category;
  const data: Omit<PurchaseItem, "id"> = {
    projectId,
    companyId: ws,
    category,
    itemName: input.itemName.trim(),
    description: input.description || "",
    locations: (input.locations || []).map((l) => l.trim()).filter(Boolean),
    coverImageUrl: input.coverImageUrl || photos[0]?.url || "",
    photos,
    purchaseResponsibility: input.purchaseResponsibility,
    currency: totals.currency,
    quantity: totals.quantity,
    unitPriceRMB: totals.unitPriceRMB,
    unitPriceSGD: totals.unitPriceSGD,
    totalRMB: totals.totalRMB,
    totalSGD: totals.totalSGD,
    gstEnabled,
    purchaseStatus: input.purchaseStatus,
    action: input.action?.trim() || "",
    createdBy: actor.uid,
    createdByName: actorDisplayName(actor),
    createdAt: now,
    updatedBy: "",
    updatedByName: "",
    updatedAt: "",
    // Lighting-only. Never write lightingSpecifications: undefined — Firestore
    // rejects undefined field values (Kitchen / Bathroom create was failing).
    ...(category === "LIGHTING"
      ? {
          lightingSpecifications: {
            watt: input.lightingSpecifications?.watt?.trim() || "",
            fittingColour:
              input.lightingSpecifications?.fittingColour?.trim() || "",
            colourTemperature:
              input.lightingSpecifications?.colourTemperature?.trim() || "",
            cutOutSize:
              input.lightingSpecifications?.cutOutSize?.trim() || "",
          },
        }
      : {}),
  };

  if (AUTH_BYPASS) {
    const item = { id: `pur-${Date.now()}`, ...data };
    demoPurchases = [...demoPurchases, item];
    if (
      input.unitCost != null &&
      Number.isFinite(Number(input.unitCost))
    ) {
      const cost = await writePrivateCost(
        projectId,
        item.id,
        ws,
        Number(input.unitCost),
        totals.quantity,
        actor.uid,
      );
      return mergePrivateCost(item, cost);
    }
    return item;
  }

  const { updatedBy: _u, updatedByName: _un, updatedAt: _ut, ...createData } =
    data;
  void _u;
  void _un;
  void _ut;
  const refDoc = await addDoc(collection(getFirebaseDb(), purchasesPath(projectId, ws)), {
    ...createData,
    createdAt: serverTimestamp(),
  });
  const created: PurchaseItem = { id: refDoc.id, ...data };
  if (
    input.unitCost != null &&
    Number.isFinite(Number(input.unitCost))
  ) {
    const cost = await writePrivateCost(
      projectId,
      refDoc.id,
      ws,
      Number(input.unitCost),
      totals.quantity,
      actor.uid,
    );
    return mergePrivateCost(created, cost);
  }
  return created;
}

export async function updatePurchase(
  projectId: string,
  purchaseId: string,
  patch: Partial<PurchaseInput>,
  actor: PurchaseActor,
  rmbToSgdRate = DEFAULT_RMB_TO_SGD_RATE,
  workspaceId?: string,
  options?: { touchAudit?: boolean },
) {
  const ws = purchaseWorkspace(workspaceId);
  const existing = (await listPurchases(projectId, { rmbToSgdRate, workspaceId: ws })).find(
    (p) => p.id === purchaseId,
  );
  if (!existing) throw new Error("Purchase item not found");
  if (!canEditPurchase(actor)) {
    throw new Error("You do not have permission to edit this item.");
  }

  const currency = patch.currency ?? existing.currency;
  const quantity = patch.quantity ?? existing.quantity;
  const unitPriceRMB = patch.unitPriceRMB ?? existing.unitPriceRMB;
  const unitPriceSGD = patch.unitPriceSGD ?? existing.unitPriceSGD;
  const gstInPatch = Object.prototype.hasOwnProperty.call(patch, "gstEnabled");
  const gstEnabled =
    currency === "RMB"
      ? false
      : gstInPatch
        ? patch.gstEnabled === true
        : existing.gstEnabled === true;
  const totals = calcPurchaseTotals({
    currency,
    quantity,
    unitPriceRMB,
    unitPriceSGD,
    rmbToSgdRate,
    gstEnabled,
  });
  const photos = patch.photos ?? existing.photos;
  const category = patch.category ?? existing.category;

  const payload = {
    category,
    itemName: (patch.itemName ?? existing.itemName).trim(),
    description: patch.description ?? existing.description,
    locations: (patch.locations ?? existing.locations)
      .map((l) => l.trim())
      .filter(Boolean),
    coverImageUrl:
      patch.coverImageUrl ??
      existing.coverImageUrl ??
      photos[0]?.url ??
      "",
    photos,
    purchaseResponsibility:
      patch.purchaseResponsibility ?? existing.purchaseResponsibility,
    currency: totals.currency,
    quantity: totals.quantity,
    unitPriceRMB: totals.unitPriceRMB,
    unitPriceSGD: totals.unitPriceSGD,
    totalRMB: totals.totalRMB,
    totalSGD: totals.totalSGD,
    gstEnabled,
    purchaseStatus: patch.purchaseStatus ?? existing.purchaseStatus,
    action: (patch.action ?? existing.action ?? "").trim(),
    // Lighting-only. Omit for Kitchen / Bathroom — never write undefined.
    ...(category === "LIGHTING"
      ? {
          lightingSpecifications: {
            watt:
              patch.lightingSpecifications?.watt ??
              existing.lightingSpecifications?.watt ??
              "",
            fittingColour:
              patch.lightingSpecifications?.fittingColour ??
              existing.lightingSpecifications?.fittingColour ??
              "",
            colourTemperature:
              patch.lightingSpecifications?.colourTemperature ??
              existing.lightingSpecifications?.colourTemperature ??
              "",
            cutOutSize:
              patch.lightingSpecifications?.cutOutSize ??
              existing.lightingSpecifications?.cutOutSize ??
              "",
          },
        }
      : {}),
  };

  const touchAudit = options?.touchAudit !== false;
  const publicChanged = hasPublicPurchaseChanges(
    existing,
    payload as Record<string, unknown>,
  );
  const wantsCost =
    actor.canManageAll &&
    patch.unitCost !== undefined &&
    !actor.isClient;
  const existingCost = await readPrivateCost(projectId, purchaseId, ws);
  const nextCostValue =
    patch.unitCost === null
      ? null
      : patch.unitCost != null && Number.isFinite(Number(patch.unitCost))
        ? Number(patch.unitCost)
        : undefined;
  const costChanged =
    wantsCost &&
    nextCostValue !== undefined &&
    (nextCostValue === null
      ? existingCost != null
      : existingCost?.unitCost !== nextCostValue);

  const currencyChanged =
    patch.currency !== undefined && patch.currency !== existing.currency;

  const costInPatch = Object.prototype.hasOwnProperty.call(patch, "unitCost");
  const privateCostNeedsWrite =
    actor.canManageAll &&
    !actor.isClient &&
    (costInPatch ||
      (existingCost != null &&
        (patch.quantity !== undefined || currencyChanged)));

  if (!publicChanged && !costChanged) {
    return mergePrivateCost(
      { ...existing, id: purchaseId },
      existingCost,
    );
  }

  const auditPatch =
    touchAudit && publicChanged
      ? {
          updatedBy: actor.uid,
          updatedByName: actorDisplayName(actor),
          updatedAt: nowIso(),
        }
      : {};

  const writePayload = { ...payload, ...auditPatch };

  if (publicChanged) {
    if (AUTH_BYPASS) {
      demoPurchases = demoPurchases.map((p) =>
        p.id === purchaseId ? { ...p, ...writePayload } : p,
      );
    } else {
      await updateDoc(doc(getFirebaseDb(), purchasesPath(projectId, ws), purchaseId), {
        ...writePayload,
        ...(auditPatch.updatedAt ? { updatedAt: serverTimestamp() } : {}),
      });
    }
  }

  let mergedCost: PurchasePrivateCost | null = existingCost;

  if (privateCostNeedsWrite) {
    if (costInPatch) {
      if (
        patch.unitCost == null ||
        !Number.isFinite(Number(patch.unitCost))
      ) {
        await deletePrivateCost(projectId, purchaseId, ws);
        mergedCost = null;
      } else {
        mergedCost = await writePrivateCost(
          projectId,
          purchaseId,
          ws,
          Number(patch.unitCost),
          totals.quantity,
          actor.uid,
        );
      }
    } else if (existingCost) {
      mergedCost = await writePrivateCost(
        projectId,
        purchaseId,
        ws,
        existingCost.unitCost,
        totals.quantity,
        actor.uid,
      );
    }
  }

  return mergePrivateCost(
    { ...existing, ...(publicChanged ? writePayload : {}), id: purchaseId },
    mergedCost,
  );
}

/** Recalculate SGD totals after project exchange rate changes. */
export async function recalculatePurchaseTotals(
  projectId: string,
  rmbToSgdRate: number,
  actor: PurchaseActor,
  workspaceId?: string,
) {
  if (!actor.canManageAll) {
    throw new Error("Only studio users can change the exchange rate.");
  }
  const ws = purchaseWorkspace(workspaceId);
  const items = await listPurchases(projectId, { rmbToSgdRate, workspaceId: ws });
  for (const item of items) {
    // SGD items are entered directly in SGD and never convert off the RMB
    // rate — leave them completely untouched (no rewrite, no updatedAt bump).
    if (item.currency === "SGD") continue;
    await updatePurchase(
      projectId,
      item.id,
      {
        quantity: item.quantity,
        unitPriceRMB: item.unitPriceRMB,
      },
      actor,
      rmbToSgdRate,
      ws,
      { touchAudit: false },
    );
  }
  if (AUTH_BYPASS) {
    demoRates[projectId] = rmbToSgdRate;
  }
}

export async function deletePurchase(
  projectId: string,
  purchaseId: string,
  actor: PurchaseActor,
  workspaceId?: string,
) {
  if (!canEditPurchase(actor)) {
    throw new Error("You do not have permission to delete purchase items.");
  }
  const ws = purchaseWorkspace(workspaceId);
  const existing = (await listPurchases(projectId, { workspaceId: ws })).find(
    (p) => p.id === purchaseId,
  );
  if (!existing) return;

  if (!AUTH_BYPASS) {
    await Promise.all(
      existing.photos
        .filter((p) => p.storagePath && p.storagePath !== "demo")
        .map(async (p) => {
          try {
            await deleteObject(ref(getFirebaseStorage(), p.storagePath));
          } catch {
            /* ignore */
          }
          if (p.thumbnailPath) {
            try {
              await deleteObject(ref(getFirebaseStorage(), p.thumbnailPath));
            } catch {
              /* ignore */
            }
          }
        }),
    );
    await deletePrivateCost(projectId, purchaseId, ws);
    await deleteDoc(doc(getFirebaseDb(), purchasesPath(projectId, ws), purchaseId));
  } else {
    await deletePrivateCost(projectId, purchaseId, ws);
  }
  demoPurchases = demoPurchases.filter((p) => p.id !== purchaseId);
}

export async function duplicatePurchase(
  projectId: string,
  purchaseId: string,
  actor: PurchaseActor,
  rmbToSgdRate = DEFAULT_RMB_TO_SGD_RATE,
  workspaceId?: string,
) {
  const ws = purchaseWorkspace(workspaceId);
  const existing = (
    await listPurchases(projectId, {
      rmbToSgdRate,
      workspaceId: ws,
      includePrivateCost: true,
    })
  ).find((p) => p.id === purchaseId);
  if (!existing) throw new Error("Purchase item not found");
  if (actor.isClient || !canManagePurchase(actor, existing)) {
    throw new Error("Cannot duplicate this item.");
  }
  return createPurchase(
    projectId,
    {
      category: existing.category,
      itemName: `${existing.itemName} (copy)`,
      description: existing.description,
      locations: [...existing.locations],
      ...(existing.category === "LIGHTING" && existing.lightingSpecifications
        ? {
            lightingSpecifications: { ...existing.lightingSpecifications },
          }
        : {}),
      coverImageUrl: existing.coverImageUrl,
      photos: existing.photos.map((p) => ({ ...p })),
      purchaseResponsibility: existing.purchaseResponsibility,
      currency: existing.currency,
      quantity: existing.quantity,
      unitPriceRMB: existing.unitPriceRMB,
      unitPriceSGD: existing.unitPriceSGD,
      purchaseStatus: "TO_CONFIRM",
      action: existing.action,
      unitCost:
        existing.unitCost != null && Number.isFinite(existing.unitCost)
          ? existing.unitCost
          : null,
      gstEnabled: existing.gstEnabled,
    },
    actor,
    rmbToSgdRate,
    ws,
  );
}

function uniqueFileName(file: File) {
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safe}`;
}

export async function uploadPurchasePhotos(
  projectId: string,
  purchaseId: string,
  files: File[],
  actor: PurchaseActor,
  rmbToSgdRate = DEFAULT_RMB_TO_SGD_RATE,
  onProgress?: (pct: number) => void,
  workspaceId?: string,
) {
  const ws = purchaseWorkspace(workspaceId);
  const existing = (await listPurchases(projectId, { rmbToSgdRate, workspaceId: ws })).find(
    (p) => p.id === purchaseId,
  );
  if (!existing) throw new Error("Purchase item not found");
  if (!canManagePurchasePhotos(actor, existing)) {
    throw new Error("You do not have permission to upload photos.");
  }

  const uploaded: PurchasePhoto[] = [];
  for (let i = 0; i < files.length; i += 1) {
    const raw = files[i];
    if (!raw.type.startsWith("image/")) continue;
    if (raw.size > 20 * 1024 * 1024) {
      throw new Error(`${raw.name} is larger than 20MB.`);
    }
    const file = await compressImageFile(raw);

    if (AUTH_BYPASS) {
      uploaded.push({
        id: `pp-${Date.now()}-${i}`,
        url: URL.createObjectURL(file),
        storagePath: "demo",
        fileName: file.name,
        sizeBytes: file.size,
      });
      continue;
    }

    const path = storagePurchasePhotoPath(
      projectId,
      purchaseId,
      uniqueFileName(file),
      ws,
    );
    const storageRef = ref(getFirebaseStorage(), path);
    const task = uploadBytesResumable(storageRef, file, {
      contentType: file.type || "image/jpeg",
      customMetadata: {
        uploadedBy: actor.uid,
        purchaseId,
        projectId,
        workspaceId: ws,
        purchaseResponsibility: existing.purchaseResponsibility,
      },
    });
    await new Promise<void>((resolve, reject) => {
      task.on(
        "state_changed",
        (snap) => {
          if (onProgress) {
            const base = (i / files.length) * 100;
            const part =
              (snap.bytesTransferred / snap.totalBytes) * (100 / files.length);
            onProgress(Math.round(base + part));
          }
        },
        reject,
        () => resolve(),
      );
    });
    let thumbnailPath: string | undefined;
    let thumbnailUrl: string | undefined;
    try {
      const thumb = await createImageThumbnail(file);
      if (thumb) {
        const thumbPath = thumbnailStoragePath(path);
        const thumbRef = ref(getFirebaseStorage(), thumbPath);
        await uploadBytes(thumbRef, thumb, {
          contentType: "image/jpeg",
          customMetadata: {
            kind: "thumbnail",
            uploadedBy: actor.uid,
            purchaseId,
            projectId,
            workspaceId: ws,
          },
        });
        thumbnailPath = thumbPath;
        thumbnailUrl = await getDownloadURL(thumbRef);
      }
    } catch {
      thumbnailPath = undefined;
      thumbnailUrl = undefined;
    }

    uploaded.push({
      id: `pp-${Date.now()}-${i}`,
      url: await getDownloadURL(storageRef),
      storagePath: path,
      ...(thumbnailPath ? { thumbnailPath } : {}),
      ...(thumbnailUrl ? { thumbnailUrl } : {}),
      fileName: file.name,
      sizeBytes: file.size,
    });
  }

  const photos = [...existing.photos, ...uploaded];
  return updatePurchase(
    projectId,
    purchaseId,
    { photos, coverImageUrl: existing.coverImageUrl || photos[0]?.url || "" },
    actor,
    rmbToSgdRate,
    ws,
  );
}

export async function removePurchasePhoto(
  projectId: string,
  purchaseId: string,
  photoId: string,
  actor: PurchaseActor,
  rmbToSgdRate = DEFAULT_RMB_TO_SGD_RATE,
  workspaceId?: string,
) {
  const ws = purchaseWorkspace(workspaceId);
  const existing = (await listPurchases(projectId, { rmbToSgdRate, workspaceId: ws })).find(
    (p) => p.id === purchaseId,
  );
  if (!existing) throw new Error("Purchase item not found");
  if (!canManagePurchasePhotos(actor, existing)) {
    throw new Error("You do not have permission to remove photos.");
  }
  const target = existing.photos.find((p) => p.id === photoId);
  const photos = existing.photos.filter((p) => p.id !== photoId);
  if (
    target &&
    !AUTH_BYPASS &&
    target.storagePath &&
    target.storagePath !== "demo"
  ) {
    try {
      await deleteObject(ref(getFirebaseStorage(), target.storagePath));
    } catch {
      /* ignore */
    }
    if (target.thumbnailPath) {
      try {
        await deleteObject(ref(getFirebaseStorage(), target.thumbnailPath));
      } catch {
        /* ignore */
      }
    }
  }
  const coverImageUrl =
    existing.coverImageUrl && target && existing.coverImageUrl === target.url
      ? photos[0]?.url || ""
      : existing.coverImageUrl || photos[0]?.url || "";
  return updatePurchase(
    projectId,
    purchaseId,
    { photos, coverImageUrl },
    actor,
    rmbToSgdRate,
    ws,
  );
}

export type PurchaseCategoryPublicSummary = {
  subTotalSgd: number;
  gstSgd: number;
  totalSgd: number;
  totalRmb: number;
};

export function purchaseCategoryPublicSummary(
  summary: ReturnType<typeof summarizeCategory>,
): PurchaseCategoryPublicSummary {
  return {
    subTotalSgd: summary.publicSubTotalSGD,
    gstSgd: summary.totalPublicGst,
    totalSgd: summary.totalSGD,
    totalRmb: summary.totalRMB,
  };
}

export function summarizeCategory(
  items: PurchaseItem[],
  rmbToSgdRate = DEFAULT_RMB_TO_SGD_RATE,
) {
  const active = items.filter((i) => i.purchaseStatus !== "CANCELLED");
  let totalCostRMB = 0;
  let totalCostSgdBeforeGst = 0;
  let totalPrivateGst = 0;
  let totalCostSGD = 0;
  let totalPublicGst = 0;
  let totalPublicSubTotal = 0;
  for (const item of active) {
    const costs = resolvePurchaseCostBreakdown(item, rmbToSgdRate);
    if (costs) {
      totalCostRMB += costs.totalCostRmb;
      totalCostSgdBeforeGst += costs.baseCostSgd;
      totalPrivateGst += costs.gstAmount;
      totalCostSGD += costs.totalCostSgd;
    }
    const publicTotals = calcPurchaseTotals({
      currency: item.currency,
      quantity: item.quantity,
      unitPriceRMB: item.unitPriceRMB,
      unitPriceSGD: item.unitPriceSGD,
      rmbToSgdRate,
      gstEnabled: item.gstEnabled,
    });
    totalPublicGst += publicTotals.publicGstAmount ?? 0;
    const lineSub =
      publicTotals.currency === "SGD"
        ? publicTotals.baseTotalSGD
        : publicTotals.totalSGD;
    totalPublicSubTotal += lineSub;
  }
  const totalSGD = roundMoney(
    active.reduce(
      (s, i) =>
        s +
        calcPurchaseTotals({
          currency: i.currency,
          quantity: i.quantity,
          unitPriceRMB: i.unitPriceRMB,
          unitPriceSGD: i.unitPriceSGD,
          rmbToSgdRate,
          gstEnabled: i.gstEnabled,
        }).totalSGD,
      0,
    ),
  );
  return {
    count: items.length,
    totalRMB: roundMoney(active.reduce((s, i) => s + i.totalRMB, 0)),
    totalSGD,
    totalCostRMB: roundMoney(totalCostRMB),
    totalCostSgdBeforeGst: roundMoney(totalCostSgdBeforeGst),
    totalGst: roundMoney(totalPrivateGst),
    totalPublicGst: roundMoney(totalPublicGst),
    publicSubTotalSGD: roundMoney(totalPublicSubTotal),
    totalCostSGD: roundMoney(totalCostSGD),
  };
}

export function exportPurchasesCsv(
  items: PurchaseItem[],
  options?: { includePrivateCost?: boolean; rmbToSgdRate?: number },
) {
  const includeCost = options?.includePrivateCost === true;
  const rate = options?.rmbToSgdRate ?? DEFAULT_RMB_TO_SGD_RATE;
  const headers = [
    "Category",
    "Item",
    "Description",
    "Locations",
    "Watt",
    "Fitting colour",
    "Colour temperature",
    "Cut-out size",
    "Purchased by",
    "Quantity",
    "Currency",
    "Unit Price",
    "Total RMB",
    "Total SGD",
    ...(includeCost
      ? ["Cost RMB", "GST SGD", "Total Cost RMB", "Total Cost SGD"]
      : []),
    "Status",
    "Action",
    "Cover photo URL",
  ];
  const rows = items.map((item) => {
    const costs = includeCost
      ? resolvePurchaseCostBreakdown(item, rate)
      : null;
    return [
      item.category,
      item.itemName,
      item.description,
      item.locations.join(" / "),
      item.lightingSpecifications?.watt || "",
      item.lightingSpecifications?.fittingColour || "",
      item.lightingSpecifications?.colourTemperature || "",
      item.lightingSpecifications?.cutOutSize || "",
      item.purchaseResponsibility,
      String(item.quantity),
      item.currency,
      String(item.currency === "SGD" ? item.unitPriceSGD : item.unitPriceRMB),
      item.currency === "SGD" ? "" : String(item.totalRMB),
      String(item.totalSGD),
      ...(includeCost
        ? costs
          ? [
              String(item.unitCost),
              String(costs.gstAmount),
              String(costs.totalCostRmb),
              String(costs.totalCostSgd),
            ]
          : ["", "", "", ""]
        : []),
      item.purchaseStatus,
      item.action || "",
      item.coverImageUrl || "",
    ];
  });
  const escape = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
  return [headers, ...rows]
    .map((row) => row.map((cell) => escape(String(cell))).join(","))
    .join("\n");
}
