"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  SiteButton,
  SiteField,
  SiteInput,
} from "@/components/progress/primitives";
import {
  SiteSaveButton,
  type SiteSaveUiState,
} from "@/components/ui/site-save-button";
import { useInlineSaveFeedback } from "@/components/ui/inline-save-feedback";
import { parseMoney, formatSgd, roundMoney } from "@/lib/money";
import {
  loadPurchaseExpenseSummary,
  savePurchaseExpenseSummary,
  type PurchaseExpenseCustomLine,
} from "@/lib/services/purchase-expense-summary";
import { summarizeCategory } from "@/lib/services/purchases";
import {
  PURCHASE_CATEGORY_LABELS,
  PURCHASE_PRODUCT_CATEGORIES,
  type PurchaseCategory,
} from "@/lib/types";

function parseOptionalMoney(raw: string): number {
  if (!raw.trim()) return 0;
  return roundMoney(parseMoney(raw));
}

function newCustomLine(): PurchaseExpenseCustomLine {
  return {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: "",
    amountSgd: 0,
  };
}

export function PurchasesExpenseSummary({
  projectId,
  workspaceId,
  rate,
  categoryTotals,
  categoryProcurement,
  totalsLoading,
  totalsError,
  actor,
  clientMode,
  showPrivateCost,
}: {
  projectId: string;
  workspaceId: string;
  rate: number;
  categoryTotals: Partial<Record<PurchaseCategory, number>> | null;
  categoryProcurement: Partial<
    Record<PurchaseCategory, ReturnType<typeof summarizeCategory>>
  > | null;
  totalsLoading: boolean;
  totalsError: string;
  actor: { uid: string; displayName: string } | null;
  clientMode: boolean;
  showPrivateCost: boolean;
}) {
  const saveFeedback = useInlineSaveFeedback();
  const [quotationDraft, setQuotationDraft] = useState("");
  const [customLines, setCustomLines] = useState<PurchaseExpenseCustomLine[]>(
    () => [newCustomLine(), newCustomLine()],
  );
  const [baseline, setBaseline] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);

  const canSave = Boolean(actor) && (!clientMode || actor);

  useEffect(() => {
    let cancelled = false;
    void loadPurchaseExpenseSummary(projectId, workspaceId)
      .then((data) => {
        if (cancelled) return;
        setQuotationDraft(
          data.quotationVoSgd > 0 ? String(data.quotationVoSgd) : "",
        );
        const lines =
          data.customLines.length >= 2
            ? data.customLines
            : [
                ...data.customLines,
                ...Array.from({
                  length: Math.max(0, 2 - data.customLines.length),
                }).map(() => newCustomLine()),
              ];
        setCustomLines(lines);
        setBaseline(
          JSON.stringify({
            quotationVoSgd: data.quotationVoSgd,
            customLines: data.customLines,
          }),
        );
        setLoadError("");
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : "Could not load expense summary.",
        );
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, workspaceId]);

  const autoRows = PURCHASE_PRODUCT_CATEGORIES.map((cat) => ({
    key: cat,
    label: PURCHASE_CATEGORY_LABELS[cat],
    amount:
      totalsLoading || totalsError || categoryTotals == null
        ? null
        : (categoryTotals[cat] ?? 0),
  }));

  const procurementRows = useMemo(() => {
    if (
      !showPrivateCost ||
      totalsLoading ||
      totalsError ||
      categoryProcurement == null
    ) {
      return [];
    }
    const rows: { key: string; label: string; amount: number }[] = [];
    let grandBefore = 0;
    let grandGst = 0;
    let grandTotal = 0;
    for (const cat of PURCHASE_PRODUCT_CATEGORIES) {
      const s = categoryProcurement[cat];
      if (!s) continue;
      rows.push({
        key: `${cat}-before-gst`,
        label: `${PURCHASE_CATEGORY_LABELS[cat]} — Cost (before GST)`,
        amount: s.totalCostSgdBeforeGst,
      });
      rows.push({
        key: `${cat}-gst`,
        label: `${PURCHASE_CATEGORY_LABELS[cat]} — GST`,
        amount: s.totalGst,
      });
      rows.push({
        key: `${cat}-incl-gst`,
        label: `${PURCHASE_CATEGORY_LABELS[cat]} — Total cost incl. GST`,
        amount: s.totalCostSGD,
      });
      grandBefore += s.totalCostSgdBeforeGst;
      grandGst += s.totalGst;
      grandTotal += s.totalCostSGD;
    }
    rows.push({
      key: "grand-before-gst",
      label: "All categories — Cost (before GST)",
      amount: roundMoney(grandBefore),
    });
    rows.push({
      key: "grand-gst",
      label: "All categories — GST",
      amount: roundMoney(grandGst),
    });
    rows.push({
      key: "grand-incl-gst",
      label: "All categories — Total cost incl. GST",
      amount: roundMoney(grandTotal),
    });
    return rows;
  }, [
    categoryProcurement,
    showPrivateCost,
    totalsError,
    totalsLoading,
  ]);

  const quotationValue = parseOptionalMoney(quotationDraft);
  const customTotal = useMemo(
    () =>
      roundMoney(
        customLines.reduce(
          (sum, line) =>
            line.name.trim() ? sum + parseOptionalMoney(String(line.amountSgd)) : sum,
          0,
        ),
      ),
    [customLines],
  );

  const total = useMemo(() => {
    if (totalsLoading || totalsError || categoryTotals == null) return null;
    const auto = PURCHASE_PRODUCT_CATEGORIES.reduce(
      (sum, cat) => sum + (categoryTotals[cat] ?? 0),
      0,
    );
    return roundMoney(auto + quotationValue + customTotal);
  }, [
    categoryTotals,
    customTotal,
    quotationValue,
    totalsError,
    totalsLoading,
  ]);

  const isDirty = useMemo(() => {
    const snapshot = JSON.stringify({
      quotationVoSgd: quotationValue,
      customLines: customLines
        .filter((l) => l.name.trim())
        .map((l) => ({
          id: l.id,
          name: l.name.trim(),
          amountSgd: parseOptionalMoney(String(l.amountSgd)),
        })),
    });
    return snapshot !== baseline;
  }, [baseline, customLines, quotationValue]);

  const saveState = useMemo((): SiteSaveUiState => {
    if (saveFeedback.visual === "saving") return "saving";
    if (saveFeedback.visual === "error") return "error";
    if (isDirty) return "dirty";
    return "saved";
  }, [isDirty, saveFeedback.visual]);

  const onSave = useCallback(async () => {
    if (!actor || busy) return;
  if (!isDirty) {
      saveFeedback.reportNoChanges();
      return;
    }
    saveFeedback.startSaving();
    setBusy(true);
    try {
      const saved = await savePurchaseExpenseSummary(
        projectId,
        {
          quotationVoSgd: quotationValue,
          customLines: customLines.map((line) => ({
            ...line,
            amountSgd: parseOptionalMoney(String(line.amountSgd)),
          })),
        },
        actor,
        workspaceId,
      );
      setBaseline(
        JSON.stringify({
          quotationVoSgd: saved.quotationVoSgd,
          customLines: saved.customLines,
        }),
      );
      saveFeedback.reportSuccess();
    } catch (err) {
      saveFeedback.reportError();
      setLoadError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }, [
    actor,
    busy,
    customLines,
    isDirty,
    projectId,
    quotationValue,
    saveFeedback,
    workspaceId,
  ]);

  return (
    <div className="site-purchase-expense-summary">
      {(loadError || totalsError) && (
        <p className="site-inline-error" role="alert">
          {loadError || totalsError}
        </p>
      )}
      <div className="site-purchase-table-wrap">
        <div className="site-purchase-table-scroller">
          <table className="site-purchase-table site-purchase-expense-table">
            <thead>
              <tr>
                <th>Description</th>
                <th>Amount (SGD)</th>
              </tr>
            </thead>
            <tbody>
              {autoRows.map((row) => (
                <tr key={row.key}>
                  <td>{row.label}</td>
                  <td>
                    {row.amount == null
                      ? "—"
                      : formatSgd(row.amount)}
                  </td>
                </tr>
              ))}
              {procurementRows.map((row) => (
                <tr key={row.key} className="site-purchase-expense-procurement">
                  <td>{row.label}</td>
                  <td>{formatSgd(row.amount)}</td>
                </tr>
              ))}
              <tr>
                <td>Quotation &amp; VO</td>
                <td>
                  <SiteInput
                    className="site-purchase-inline site-purchase-price"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={quotationDraft}
                    onChange={(e) => setQuotationDraft(e.target.value)}
                    placeholder="0.00"
                    disabled={!canSave}
                  />
                </td>
              </tr>
              {customLines.map((line, index) => (
                <tr key={line.id}>
                  <td>
                    <SiteInput
                      value={line.name}
                      onChange={(e) =>
                        setCustomLines((prev) =>
                          prev.map((row, i) =>
                            i === index
                              ? { ...row, name: e.target.value }
                              : row,
                          ),
                        )
                      }
                      placeholder="Expense name"
                      disabled={!canSave}
                    />
                  </td>
                  <td>
                    <div
                      style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "center",
                      }}
                    >
                      <SiteInput
                        className="site-purchase-inline site-purchase-price"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={
                          line.amountSgd ? String(line.amountSgd) : ""
                        }
                        onChange={(e) =>
                          setCustomLines((prev) =>
                            prev.map((row, i) =>
                              i === index
                                ? {
                                    ...row,
                                    amountSgd: parseOptionalMoney(e.target.value),
                                  }
                                : row,
                            ),
                          )
                        }
                        placeholder="0.00"
                        disabled={!canSave}
                      />
                      {customLines.length > 1 ? (
                        <SiteButton
                          type="button"
                          variant="ghost"
                          aria-label="Remove row"
                          onClick={() =>
                            setCustomLines((prev) =>
                              prev.filter((_, i) => i !== index),
                            )
                          }
                          disabled={!canSave}
                        >
                          <Trash2 size={14} />
                        </SiteButton>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>
                  <SiteButton
                    type="button"
                    variant="soft"
                    onClick={() =>
                      setCustomLines((prev) => [...prev, newCustomLine()])
                    }
                    disabled={!canSave}
                  >
                    <Plus size={14} /> Add
                  </SiteButton>
                </td>
              </tr>
              <tr className="site-purchase-expense-total-row">
                <td>
                  <strong>TOTAL</strong>
                </td>
                <td>
                  <strong>
                    {total == null ? "—" : formatSgd(total)}
                  </strong>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      <div className="sl-save-toolbar-host">
        <SiteSaveButton
          type="button"
          state={saveState}
          feedback={saveFeedback}
          disabled={!canSave || busy}
          onSave={() => void onSave()}
        />
      </div>
      <span className="site-purchase-muted" style={{ marginTop: 8, display: "block" }}>
        Exchange rate in effect: {rate}
      </span>
    </div>
  );
}