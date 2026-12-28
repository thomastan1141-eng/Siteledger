import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { getFirebaseDb } from "../firebase";
import { AUTH_BYPASS } from "../demo";
import { purchaseExpenseSummaryPath, requireTenantId } from "../paths";

export type PurchaseExpenseCustomLine = {
  id: string;
  name: string;
  amountSgd: number;
};

export type PurchaseExpenseSummaryData = {
  quotationVoSgd: number;
  customLines: PurchaseExpenseCustomLine[];
  updatedBy?: string;
  updatedByName?: string;
  updatedAt?: string;
};

const SUMMARY_DOC_ID = "expense";

const demoSummary = new Map<string, PurchaseExpenseSummaryData>();

function summaryKey(projectId: string, workspaceId: string) {
  return `${workspaceId}:${projectId}`;
}

function emptySummary(): PurchaseExpenseSummaryData {
  return { quotationVoSgd: 0, customLines: [] };
}

function mapSummary(
  raw: Record<string, unknown> | undefined,
): PurchaseExpenseSummaryData {
  if (!raw) return emptySummary();
  const customLines = Array.isArray(raw.customLines)
    ? raw.customLines
        .map((row) => {
          if (!row || typeof row !== "object") return null;
          const r = row as Record<string, unknown>;
          const name = String(r.name || "").trim();
          const amount = Number(r.amountSgd);
          if (!name || !Number.isFinite(amount)) return null;
          return {
            id: String(r.id || `line-${name}`),
            name,
            amountSgd: Math.round(amount * 100) / 100,
          };
        })
        .filter(Boolean)
    : [];
  const quotation = Number(raw.quotationVoSgd);
  return {
    quotationVoSgd: Number.isFinite(quotation) ? Math.round(quotation * 100) / 100 : 0,
    customLines: customLines as PurchaseExpenseCustomLine[],
    updatedBy: raw.updatedBy ? String(raw.updatedBy) : undefined,
    updatedByName: raw.updatedByName ? String(raw.updatedByName) : undefined,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : undefined,
  };
}

export async function loadPurchaseExpenseSummary(
  projectId: string,
  workspaceId?: string,
): Promise<PurchaseExpenseSummaryData> {
  const ws = requireTenantId(workspaceId);
  if (AUTH_BYPASS) {
    return demoSummary.get(summaryKey(projectId, ws)) ?? emptySummary();
  }
  const ref = doc(
    getFirebaseDb(),
    purchaseExpenseSummaryPath(projectId, ws),
    SUMMARY_DOC_ID,
  );
  const snap = await getDoc(ref);
  return mapSummary(snap.exists() ? snap.data() : undefined);
}

export async function savePurchaseExpenseSummary(
  projectId: string,
  data: {
    quotationVoSgd: number;
    customLines: PurchaseExpenseCustomLine[];
  },
  actor: { uid: string; displayName: string },
  workspaceId?: string,
): Promise<PurchaseExpenseSummaryData> {
  const ws = requireTenantId(workspaceId);
  const trimmedLines = data.customLines
    .map((line) => ({
      id: line.id,
      name: line.name.trim(),
      amountSgd: Math.round(line.amountSgd * 100) / 100,
    }))
    .filter((line) => line.name && Number.isFinite(line.amountSgd));
  const payload: PurchaseExpenseSummaryData = {
    quotationVoSgd: Math.round((data.quotationVoSgd || 0) * 100) / 100,
    customLines: trimmedLines,
    updatedBy: actor.uid,
    updatedByName: actor.displayName.trim() || actor.uid,
    updatedAt: new Date().toISOString(),
  };
  if (AUTH_BYPASS) {
    demoSummary.set(summaryKey(projectId, ws), payload);
    return payload;
  }
  const ref = doc(
    getFirebaseDb(),
    purchaseExpenseSummaryPath(projectId, ws),
    SUMMARY_DOC_ID,
  );
  await setDoc(
    ref,
    {
      quotationVoSgd: payload.quotationVoSgd,
      customLines: payload.customLines,
      updatedBy: payload.updatedBy,
      updatedByName: payload.updatedByName,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
  return payload;
}