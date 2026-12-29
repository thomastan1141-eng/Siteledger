import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { getFirebaseDb } from "../firebase";
import { AUTH_BYPASS } from "../demo";
import {
  PURCHASE_EXPENSE_PRIVATE_ANCHOR_ID,
  purchaseExpenseSummaryPath,
  purchaseExpenseSummaryPrivatePath,
  purchasesPath,
  requireTenantId,
} from "../paths";
import { PURCHASE_GST_RATE, roundMoney } from "../money";

export { PURCHASE_EXPENSE_PRIVATE_ANCHOR_ID } from "../paths";

export type PurchaseExpenseCustomLine = {
  id: string;
  name: string;
  /** Public amount before GST (legacy field name `amountSgd`). */
  amountSgd: number;
  publicGstEnabled?: boolean;
};

export type PurchaseExpensePrivateLine = {
  costBeforeGstSgd: number;
  gstEnabled: boolean;
};

export type PurchaseExpenseSummaryPublic = {
  quotationVoSgd: number;
  quotationPublicGstEnabled?: boolean;
  customLines: PurchaseExpenseCustomLine[];
  updatedBy?: string;
  updatedByName?: string;
  updatedAt?: string;
};

export type PurchaseExpenseSummaryPrivate = {
  quotation: PurchaseExpensePrivateLine;
  customByLineId: Record<string, PurchaseExpensePrivateLine>;
};

export type PurchaseExpenseSummaryData = PurchaseExpenseSummaryPublic & {
  private?: PurchaseExpenseSummaryPrivate | null;
};

const SUMMARY_DOC_ID = "expense";
const demoSummary = new Map<string, PurchaseExpenseSummaryPublic>();
const demoPrivateSummary = new Map<string, PurchaseExpenseSummaryPrivate>();

function summaryKey(projectId: string, workspaceId: string) {
  return `${workspaceId}:${projectId}`;
}

function emptyPrivateLine(): PurchaseExpensePrivateLine {
  return { costBeforeGstSgd: 0, gstEnabled: false };
}

function emptyPrivate(): PurchaseExpenseSummaryPrivate {
  return { quotation: emptyPrivateLine(), customByLineId: {} };
}

function emptySummary(): PurchaseExpenseSummaryPublic {
  return { quotationVoSgd: 0, quotationPublicGstEnabled: false, customLines: [] };
}

export function calcManualExpenseGstTotals(
  amountBeforeGst: number,
  gstEnabled: boolean,
) {
  const beforeGst = roundMoney(Math.max(0, amountBeforeGst));
  const gst = gstEnabled ? roundMoney(beforeGst * PURCHASE_GST_RATE) : 0;
  return {
    beforeGst,
    gst,
    total: roundMoney(beforeGst + gst),
  };
}

function mapCustomLine(row: Record<string, unknown>) {
  const name = String(row.name || "").trim();
  const amount = Number(row.amountSgd);
  if (!name || !Number.isFinite(amount)) return null;
  return {
    id: String(row.id || `line-${name}`),
    name,
    amountSgd: roundMoney(Math.max(0, amount)),
    publicGstEnabled: row.publicGstEnabled === true,
  } satisfies PurchaseExpenseCustomLine;
}

function mapSummaryPublic(
  raw: Record<string, unknown> | undefined,
): PurchaseExpenseSummaryPublic {
  if (!raw) return emptySummary();
  const customLines = Array.isArray(raw.customLines)
    ? raw.customLines
        .map((row) =>
          row && typeof row === "object"
            ? mapCustomLine(row as Record<string, unknown>)
            : null,
        )
        .filter(Boolean)
    : [];
  const quotation = Number(raw.quotationVoSgd);
  return {
    quotationVoSgd: Number.isFinite(quotation)
      ? roundMoney(Math.max(0, quotation))
      : 0,
    quotationPublicGstEnabled: raw.quotationPublicGstEnabled === true,
    customLines: customLines as PurchaseExpenseCustomLine[],
    updatedBy: raw.updatedBy ? String(raw.updatedBy) : undefined,
    updatedByName: raw.updatedByName ? String(raw.updatedByName) : undefined,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : undefined,
  };
}

function mapSummaryPrivate(
  raw: Record<string, unknown> | undefined,
): PurchaseExpenseSummaryPrivate {
  if (!raw) return emptyPrivate();
  const quotRaw =
    raw.quotation && typeof raw.quotation === "object"
      ? (raw.quotation as Record<string, unknown>)
      : {};
  const quotation: PurchaseExpensePrivateLine = {
    costBeforeGstSgd: Number.isFinite(Number(quotRaw.costBeforeGstSgd))
      ? roundMoney(Math.max(0, Number(quotRaw.costBeforeGstSgd)))
      : 0,
    gstEnabled: quotRaw.gstEnabled === true,
  };
  const customByLineId: Record<string, PurchaseExpensePrivateLine> = {};
  if (raw.customByLineId && typeof raw.customByLineId === "object") {
    for (const [id, line] of Object.entries(
      raw.customByLineId as Record<string, unknown>,
    )) {
      if (!line || typeof line !== "object") continue;
      const r = line as Record<string, unknown>;
      customByLineId[id] = {
        costBeforeGstSgd: Number.isFinite(Number(r.costBeforeGstSgd))
          ? roundMoney(Math.max(0, Number(r.costBeforeGstSgd)))
          : 0,
        gstEnabled: r.gstEnabled === true,
      };
    }
  }
  return { quotation, customByLineId };
}

function privateExpenseDocRef(projectId: string, workspaceId: string) {
  return doc(
    getFirebaseDb(),
    purchaseExpenseSummaryPrivatePath(
      projectId,
      workspaceId,
      PURCHASE_EXPENSE_PRIVATE_ANCHOR_ID,
    ),
  );
}

async function readPrivateExpenseSummary(
  projectId: string,
  workspaceId: string,
): Promise<PurchaseExpenseSummaryPrivate | null> {
  if (AUTH_BYPASS) {
    return demoPrivateSummary.get(summaryKey(projectId, workspaceId)) ?? null;
  }
  try {
    const ref = privateExpenseDocRef(projectId, workspaceId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    return mapSummaryPrivate(snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

async function writePrivateExpenseSummary(
  projectId: string,
  workspaceId: string,
  data: PurchaseExpenseSummaryPrivate,
  actorUid: string,
) {
  const payload = {
    quotation: data.quotation,
    customByLineId: data.customByLineId,
    updatedBy: actorUid,
    updatedAt: serverTimestamp(),
  };
  if (AUTH_BYPASS) {
    demoPrivateSummary.set(summaryKey(projectId, workspaceId), data);
    return;
  }
  await setDoc(privateExpenseDocRef(projectId, workspaceId), payload, {
    merge: true,
  });
}

async function ensureExpenseAnchorPurchase(
  projectId: string,
  workspaceId: string,
) {
  if (AUTH_BYPASS) return;
  const ref = doc(
    getFirebaseDb(),
    purchasesPath(projectId, workspaceId),
    PURCHASE_EXPENSE_PRIVATE_ANCHOR_ID,
  );
  const snap = await getDoc(ref);
  if (snap.exists()) return;
  await setDoc(ref, {
    category: "FURNITURE",
    itemName: "__expense_summary_anchor__",
    purchaseStatus: "CANCELLED",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: "system",
    updatedBy: "system",
  });
}

export async function loadPurchaseExpenseSummary(
  projectId: string,
  workspaceId?: string,
  options?: { includePrivateCost?: boolean },
): Promise<PurchaseExpenseSummaryData> {
  const ws = requireTenantId(workspaceId);
  const includePrivate = options?.includePrivateCost === true;
  if (AUTH_BYPASS) {
    const pub = demoSummary.get(summaryKey(projectId, ws)) ?? emptySummary();
    const priv = includePrivate
      ? demoPrivateSummary.get(summaryKey(projectId, ws)) ?? emptyPrivate()
      : null;
    return { ...pub, private: priv };
  }
  const ref = doc(
    getFirebaseDb(),
    purchaseExpenseSummaryPath(projectId, ws),
    SUMMARY_DOC_ID,
  );
  const snap = await getDoc(ref);
  const pub = mapSummaryPublic(
    snap.exists() ? (snap.data() as Record<string, unknown>) : undefined,
  );
  if (!includePrivate) return { ...pub, private: null };
  const priv =
    (await readPrivateExpenseSummary(projectId, ws)) ?? emptyPrivate();
  return { ...pub, private: priv };
}

export type PurchaseExpenseSummarySaveInput = {
  quotationVoSgd: number;
  quotationPublicGstEnabled: boolean;
  customLines: PurchaseExpenseCustomLine[];
  private?: PurchaseExpenseSummaryPrivate;
};

export async function savePurchaseExpenseSummary(
  projectId: string,
  data: PurchaseExpenseSummarySaveInput,
  actor: { uid: string; displayName: string },
  workspaceId?: string,
  options?: { clientMode?: boolean },
): Promise<PurchaseExpenseSummaryData> {
  const ws = requireTenantId(workspaceId);
  const clientMode = options?.clientMode === true;
  const trimmedLines = data.customLines
    .map((line) => ({
      id: line.id,
      name: line.name.trim(),
      amountSgd: roundMoney(Math.max(0, line.amountSgd)),
      publicGstEnabled: line.publicGstEnabled === true,
    }))
    .filter((line) => line.name && Number.isFinite(line.amountSgd));
  const payloadPublic: PurchaseExpenseSummaryPublic = {
    quotationVoSgd: roundMoney(Math.max(0, data.quotationVoSgd || 0)),
    quotationPublicGstEnabled: data.quotationPublicGstEnabled === true,
    customLines: trimmedLines,
    updatedBy: actor.uid,
    updatedByName: actor.displayName.trim() || actor.uid,
    updatedAt: new Date().toISOString(),
  };
  if (AUTH_BYPASS) {
    demoSummary.set(summaryKey(projectId, ws), payloadPublic);
    if (!clientMode && data.private) {
      demoPrivateSummary.set(summaryKey(projectId, ws), data.private);
    }
    return {
      ...payloadPublic,
      private: clientMode ? null : data.private ?? emptyPrivate(),
    };
  }
  const ref = doc(
    getFirebaseDb(),
    purchaseExpenseSummaryPath(projectId, ws),
    SUMMARY_DOC_ID,
  );
  await setDoc(
    ref,
    {
      quotationVoSgd: payloadPublic.quotationVoSgd,
      quotationPublicGstEnabled: payloadPublic.quotationPublicGstEnabled,
      customLines: payloadPublic.customLines,
      updatedBy: payloadPublic.updatedBy,
      updatedByName: payloadPublic.updatedByName,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  let privateOut: PurchaseExpenseSummaryPrivate | null = null;
  if (!clientMode && data.private) {
    await ensureExpenseAnchorPurchase(projectId, ws);
    await writePrivateExpenseSummary(
      projectId,
      ws,
      data.private,
      actor.uid,
    );
    privateOut = data.private;
  } else if (!clientMode) {
    privateOut = (await readPrivateExpenseSummary(projectId, ws)) ?? emptyPrivate();
  }

  return { ...payloadPublic, private: clientMode ? null : privateOut };
}

export function buildPrivateSnapshotFromLines(
  customLines: PurchaseExpenseCustomLine[],
  existing: PurchaseExpenseSummaryPrivate | null | undefined,
): PurchaseExpenseSummaryPrivate {
  const base = existing ?? emptyPrivate();
  const customByLineId: Record<string, PurchaseExpensePrivateLine> = {};
  for (const line of customLines) {
    if (!line.name.trim()) continue;
    customByLineId[line.id] =
      base.customByLineId[line.id] ?? emptyPrivateLine();
  }
  return {
    quotation: base.quotation ?? emptyPrivateLine(),
    customByLineId,
  };
}