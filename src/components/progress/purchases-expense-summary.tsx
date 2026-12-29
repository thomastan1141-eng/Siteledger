"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Plus, Trash2 } from "lucide-react";
import { SiteButton, SiteInput } from "@/components/progress/primitives";
import {
  SiteSaveButton,
  type SiteSaveUiState,
} from "@/components/ui/site-save-button";
import { useInlineSaveFeedback } from "@/components/ui/inline-save-feedback";
import { formatPurchaseSgd, parseMoney, roundMoney } from "@/lib/money";
import {
  buildPrivateSnapshotFromLines,
  calcManualExpenseGstTotals,
  loadPurchaseExpenseSummary,
  savePurchaseExpenseSummary,
  type PurchaseExpenseCustomLine,
  type PurchaseExpensePrivateLine,
  type PurchaseExpenseSummaryPrivate,
} from "@/lib/services/purchase-expense-summary";
import type {
  PurchaseCategoryPublicSummary,
  summarizeCategory,
} from "@/lib/services/purchases";
import {
  PURCHASE_CATEGORY_LABELS,
  PURCHASE_PRODUCT_CATEGORIES,
  type PurchaseCategory,
} from "@/lib/types";

function parseOptionalMoney(raw: string): number {
  if (!raw.trim()) return 0;
  return roundMoney(parseMoney(raw));
}

function emptyPrivateLine(): PurchaseExpensePrivateLine {
  return { costBeforeGstSgd: 0, gstEnabled: false };
}

function newCustomLine(): PurchaseExpenseCustomLine {
  return {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: "",
    amountSgd: 0,
    publicGstEnabled: false,
  };
}

function zeroPublicSummary(): PurchaseCategoryPublicSummary {
  return { subTotalSgd: 0, gstSgd: 0, totalSgd: 0, totalRmb: 0 };
}

type PersistSnapshot = {
  quotationVoSgd: number;
  quotationPublicGstEnabled: boolean;
  quotationPrivate: PurchaseExpensePrivateLine;
  customLines: PurchaseExpenseCustomLine[];
  customPrivateById: Record<string, PurchaseExpensePrivateLine>;
};

function snapshotFromLoaded(
  pub: Awaited<ReturnType<typeof loadPurchaseExpenseSummary>>,
  customLines: PurchaseExpenseCustomLine[],
): PersistSnapshot {
  const priv = pub.private ?? {
    quotation: emptyPrivateLine(),
    customByLineId: {},
  };
  const customPrivateById: Record<string, PurchaseExpensePrivateLine> = {};
  for (const line of customLines) {
    if (!line.name.trim()) continue;
    customPrivateById[line.id] =
      priv.customByLineId[line.id] ?? emptyPrivateLine();
  }
  return {
    quotationVoSgd: pub.quotationVoSgd,
    quotationPublicGstEnabled: pub.quotationPublicGstEnabled === true,
    quotationPrivate: priv.quotation ?? emptyPrivateLine(),
    customLines,
    customPrivateById,
  };
}

function ExpenseMoneyCell({
  children,
  privateCost,
}: {
  children: ReactNode;
  privateCost?: boolean;
}) {
  return (
    <td
      className={
        privateCost
          ? "site-purchase-expense-money-cell site-purchase-summary-private-cost"
          : "site-purchase-expense-money-cell"
      }
    >
      {children}
    </td>
  );
}

function ExpenseGstCell({
  gstEnabled,
  onGstChange,
  amount,
  readOnly,
  privateCost,
  disabled,
}: {
  gstEnabled: boolean;
  onGstChange?: (next: boolean) => void;
  amount: number;
  readOnly?: boolean;
  privateCost?: boolean;
  disabled?: boolean;
}) {
  const cellPrivate = privateCost ? " site-purchase-summary-private-cost" : "";
  if (readOnly) {
    return (
      <ExpenseMoneyCell privateCost={privateCost}>
        {formatPurchaseSgd(amount)}
      </ExpenseMoneyCell>
    );
  }
  return (
    <ExpenseMoneyCell privateCost={privateCost}>
      <label className={`site-purchase-expense-gst-wrap${cellPrivate}`}>
        <input
          type="checkbox"
          className="site-purchase-expense-gst-checkbox"
          checked={gstEnabled}
          disabled={disabled}
          onChange={(e) => onGstChange?.(e.target.checked)}
        />
        <span>{formatPurchaseSgd(amount)}</span>
      </label>
    </ExpenseMoneyCell>
  );
}

export function PurchasesExpenseSummary({
  projectId,
  workspaceId,
  rate,
  categoryPublicSummaries,
  categoryAdminSummaries,
  totalsLoading,
  totalsError,
  actor,
  clientMode,
}: {
  projectId: string;
  workspaceId: string;
  rate: number;
  categoryPublicSummaries: Partial<
    Record<PurchaseCategory, PurchaseCategoryPublicSummary>
  > | null;
  categoryAdminSummaries: Partial<
    Record<PurchaseCategory, ReturnType<typeof summarizeCategory>>
  > | null;
  totalsLoading: boolean;
  totalsError: string;
  actor: { uid: string; displayName: string } | null;
  clientMode: boolean;
}) {
  const adminPrivateColumns =
    !clientMode && categoryAdminSummaries != null;
  const saveFeedback = useInlineSaveFeedback();
  const [quotationDraft, setQuotationDraft] = useState("");
  const [quotationPublicGst, setQuotationPublicGst] = useState(false);
  const [quotationPrivateDraft, setQuotationPrivateDraft] = useState("");
  const [quotationPrivateGst, setQuotationPrivateGst] = useState(false);
  const [customLines, setCustomLines] = useState<PurchaseExpenseCustomLine[]>(
    () => [newCustomLine(), newCustomLine()],
  );
  const [customPrivateById, setCustomPrivateById] = useState<
    Record<string, PurchaseExpensePrivateLine>
  >({});
  const [baseline, setBaseline] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);

  const canSave = Boolean(actor) && (!clientMode || actor);

  useEffect(() => {
    let cancelled = false;
    void loadPurchaseExpenseSummary(projectId, workspaceId, {
      includePrivateCost: adminPrivateColumns,
    })
      .then((data) => {
        if (cancelled) return;
        setQuotationDraft(
          data.quotationVoSgd > 0 ? String(data.quotationVoSgd) : "",
        );
        setQuotationPublicGst(data.quotationPublicGstEnabled === true);
        const priv = data.private;
        setQuotationPrivateDraft(
          priv && priv.quotation.costBeforeGstSgd > 0
            ? String(priv.quotation.costBeforeGstSgd)
            : "",
        );
        setQuotationPrivateGst(priv?.quotation.gstEnabled === true);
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
        const privateMap: Record<string, PurchaseExpensePrivateLine> = {};
        for (const line of lines) {
          if (!line.name.trim()) continue;
          privateMap[line.id] =
            priv?.customByLineId[line.id] ?? emptyPrivateLine();
        }
        setCustomPrivateById(privateMap);
        const snap = snapshotFromLoaded(data, lines);
        setBaseline(JSON.stringify(snap));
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
  }, [adminPrivateColumns, projectId, workspaceId]);

  const quotationBefore = parseOptionalMoney(quotationDraft);
  const quotationPublic = calcManualExpenseGstTotals(
    quotationBefore,
    quotationPublicGst,
  );
  const quotationPrivateBefore = parseOptionalMoney(quotationPrivateDraft);
  const quotationPrivate = calcManualExpenseGstTotals(
    quotationPrivateBefore,
    quotationPrivateGst,
  );

  const customPublicRows = useMemo(() => {
    return customLines.map((line) => {
      const before = line.name.trim() ? roundMoney(line.amountSgd) : 0;
      const totals = calcManualExpenseGstTotals(
        before,
        line.publicGstEnabled === true,
      );
      return { line, ...totals };
    });
  }, [customLines]);

  const customPrivateRows = useMemo(() => {
    return customLines.map((line) => {
      const priv = customPrivateById[line.id] ?? emptyPrivateLine();
      const before =
        line.name.trim() && adminPrivateColumns
          ? roundMoney(priv.costBeforeGstSgd)
          : 0;
      const totals = calcManualExpenseGstTotals(before, priv.gstEnabled);
      return { line, priv, ...totals };
    });
  }, [adminPrivateColumns, customLines, customPrivateById]);

  const categoryRows = PURCHASE_PRODUCT_CATEGORIES.map((cat) => ({
    key: cat,
    label: PURCHASE_CATEGORY_LABELS[cat],
    publicSummary:
      totalsLoading || totalsError || categoryPublicSummaries == null
        ? null
        : (categoryPublicSummaries[cat] ?? zeroPublicSummary()),
    adminSummary:
      totalsLoading ||
      totalsError ||
      !adminPrivateColumns ||
      categoryAdminSummaries == null
        ? null
        : categoryAdminSummaries[cat],
  }));

  const grandPublic = useMemo(() => {
    if (totalsLoading || totalsError || categoryPublicSummaries == null) {
      return null;
    }
    let before = 0;
    let gst = 0;
    let total = 0;
    for (const cat of PURCHASE_PRODUCT_CATEGORIES) {
      const s = categoryPublicSummaries[cat] ?? zeroPublicSummary();
      before += s.subTotalSgd;
      gst += s.gstSgd;
      total += s.totalSgd;
    }
    before += quotationPublic.beforeGst;
    gst += quotationPublic.gst;
    total += quotationPublic.total;
    for (const row of customPublicRows) {
      if (!row.line.name.trim()) continue;
      before += row.beforeGst;
      gst += row.gst;
      total += row.total;
    }
    return {
      beforeGst: roundMoney(before),
      gst: roundMoney(gst),
      total: roundMoney(total),
    };
  }, [
    categoryPublicSummaries,
    customPublicRows,
    quotationPublic,
    totalsError,
    totalsLoading,
  ]);

  const grandPrivate = useMemo(() => {
    if (!adminPrivateColumns || categoryAdminSummaries == null) return null;
    let before = 0;
    let gst = 0;
    let total = 0;
    for (const cat of PURCHASE_PRODUCT_CATEGORIES) {
      const s = categoryAdminSummaries[cat];
      if (!s) continue;
      before += s.totalCostSgdBeforeGst;
      gst += s.totalGst;
      total += s.totalCostSGD;
    }
    before += quotationPrivate.beforeGst;
    gst += quotationPrivate.gst;
    total += quotationPrivate.total;
    for (const row of customPrivateRows) {
      if (!row.line.name.trim()) continue;
      before += row.beforeGst;
      gst += row.gst;
      total += row.total;
    }
    return {
      beforeGst: roundMoney(before),
      gst: roundMoney(gst),
      total: roundMoney(total),
    };
  }, [
    adminPrivateColumns,
    categoryAdminSummaries,
    customPrivateRows,
    quotationPrivate,
  ]);

  const currentSnapshot = useMemo((): PersistSnapshot => {
    const lines = customLines.map((line) => ({
      ...line,
      amountSgd: parseOptionalMoney(String(line.amountSgd)),
      publicGstEnabled: line.publicGstEnabled === true,
    }));
    return {
      quotationVoSgd: quotationBefore,
      quotationPublicGstEnabled: quotationPublicGst,
      quotationPrivate: {
        costBeforeGstSgd: quotationPrivateBefore,
        gstEnabled: quotationPrivateGst,
      },
      customLines: lines,
      customPrivateById: { ...customPrivateById },
    };
  }, [
    customLines,
    customPrivateById,
    quotationBefore,
    quotationPrivateBefore,
    quotationPrivateGst,
    quotationPublicGst,
  ]);

  const isDirty = useMemo(
    () => JSON.stringify(currentSnapshot) !== baseline,
    [baseline, currentSnapshot],
  );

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
      const privatePayload: PurchaseExpenseSummaryPrivate | undefined =
        adminPrivateColumns
          ? buildPrivateSnapshotFromLines(currentSnapshot.customLines, {
              quotation: currentSnapshot.quotationPrivate,
              customByLineId: currentSnapshot.customPrivateById,
            })
          : undefined;
      const saved = await savePurchaseExpenseSummary(
        projectId,
        {
          quotationVoSgd: currentSnapshot.quotationVoSgd,
          quotationPublicGstEnabled:
            currentSnapshot.quotationPublicGstEnabled,
          customLines: currentSnapshot.customLines,
          private: privatePayload,
        },
        actor,
        workspaceId,
        { clientMode },
      );
      const lines =
        saved.customLines.length >= 2
          ? saved.customLines
          : [
              ...saved.customLines,
              ...Array.from({
                length: Math.max(0, 2 - saved.customLines.length),
              }).map(() => newCustomLine()),
            ];
      setCustomLines(lines);
      setBaseline(JSON.stringify(snapshotFromLoaded(saved, lines)));
      saveFeedback.reportSuccess();
    } catch (err) {
      saveFeedback.reportError();
      setLoadError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }, [
    actor,
    adminPrivateColumns,
    busy,
    clientMode,
    currentSnapshot,
    isDirty,
    projectId,
    saveFeedback,
    workspaceId,
  ]);

  const loadingAmount = "—";
  const colCount = adminPrivateColumns ? 7 : 4;

  const moneyCols = adminPrivateColumns ? (
    <>
      <col className="site-purchase-expense-col-money-admin" />
      <col className="site-purchase-expense-col-money-admin" />
      <col className="site-purchase-expense-col-money-admin" />
      <col className="site-purchase-expense-col-money-admin" />
      <col className="site-purchase-expense-col-money-admin" />
      <col className="site-purchase-expense-col-money-admin" />
    </>
  ) : (
    <>
      <col className="site-purchase-expense-col-money" />
      <col className="site-purchase-expense-col-money" />
      <col className="site-purchase-expense-col-money" />
    </>
  );

  return (
    <div
      className={`site-purchase-expense-summary${adminPrivateColumns ? " site-purchase-expense-summary--admin" : " site-purchase-expense-summary--client"}`}
    >
      {(loadError || totalsError) && (
        <p className="site-inline-error" role="alert">
          {loadError || totalsError}
        </p>
      )}
      <div className="site-purchase-table-wrap">
        <div className="site-purchase-table-scroller">
          <table className="site-purchase-table site-purchase-expense-table">
            <colgroup>
              <col
                className={
                  adminPrivateColumns
                    ? "site-purchase-expense-col-desc-admin"
                    : "site-purchase-expense-col-desc"
                }
              />
              {moneyCols}
            </colgroup>
            <thead>
              <tr>
                <th>Description</th>
                <th>Total before GST</th>
                <th>GST</th>
                <th>Total</th>
                {adminPrivateColumns ? (
                  <>
                    <th className="site-purchase-summary-private-cost">
                      Total Cost before GST
                    </th>
                    <th className="site-purchase-summary-private-cost">GST</th>
                    <th className="site-purchase-summary-private-cost">
                      Total Cost
                    </th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {categoryRows.map((row) => (
                <tr key={row.key}>
                  <td className="site-purchase-expense-desc-cell">{row.label}</td>
                  <ExpenseMoneyCell>
                    {row.publicSummary == null
                      ? loadingAmount
                      : formatPurchaseSgd(row.publicSummary.subTotalSgd)}
                  </ExpenseMoneyCell>
                  <ExpenseMoneyCell>
                    {row.publicSummary == null
                      ? loadingAmount
                      : formatPurchaseSgd(row.publicSummary.gstSgd)}
                  </ExpenseMoneyCell>
                  <ExpenseMoneyCell>
                    {row.publicSummary == null
                      ? loadingAmount
                      : formatPurchaseSgd(row.publicSummary.totalSgd)}
                  </ExpenseMoneyCell>
                  {adminPrivateColumns ? (
                    <>
                      <ExpenseMoneyCell privateCost>
                        {row.adminSummary == null
                          ? loadingAmount
                          : formatPurchaseSgd(
                              row.adminSummary.totalCostSgdBeforeGst,
                            )}
                      </ExpenseMoneyCell>
                      <ExpenseMoneyCell privateCost>
                        {row.adminSummary == null
                          ? loadingAmount
                          : formatPurchaseSgd(row.adminSummary.totalGst)}
                      </ExpenseMoneyCell>
                      <ExpenseMoneyCell privateCost>
                        {row.adminSummary == null
                          ? loadingAmount
                          : formatPurchaseSgd(row.adminSummary.totalCostSGD)}
                      </ExpenseMoneyCell>
                    </>
                  ) : null}
                </tr>
              ))}
              <tr>
                <td className="site-purchase-expense-desc-cell">Quotation &amp; VO</td>
                <ExpenseMoneyCell>
                  <SiteInput
                    className="site-purchase-expense-input site-purchase-expense-amount-input"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={quotationDraft}
                    onChange={(e) => setQuotationDraft(e.target.value)}
                    placeholder="0.00"
                    disabled={!canSave}
                  />
                </ExpenseMoneyCell>
                <ExpenseGstCell
                  gstEnabled={quotationPublicGst}
                  amount={quotationPublic.gst}
                  onGstChange={setQuotationPublicGst}
                  disabled={!canSave}
                />
                <ExpenseMoneyCell>
                  {formatPurchaseSgd(quotationPublic.total)}
                </ExpenseMoneyCell>
                {adminPrivateColumns ? (
                  <>
                    <ExpenseMoneyCell privateCost>
                      <SiteInput
                        className="site-purchase-expense-input site-purchase-expense-amount-input site-purchase-expense-private-input"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={quotationPrivateDraft}
                        onChange={(e) => setQuotationPrivateDraft(e.target.value)}
                        placeholder="0.00"
                        disabled={!canSave}
                      />
                    </ExpenseMoneyCell>
                    <ExpenseGstCell
                      gstEnabled={quotationPrivateGst}
                      amount={quotationPrivate.gst}
                      onGstChange={setQuotationPrivateGst}
                      privateCost
                      disabled={!canSave}
                    />
                    <ExpenseMoneyCell privateCost>
                      {formatPurchaseSgd(quotationPrivate.total)}
                    </ExpenseMoneyCell>
                  </>
                ) : null}
              </tr>
              {customLines.map((line, index) => {
                const pub = customPublicRows[index];
                const privRow = customPrivateRows[index];
                return (
                  <tr key={line.id}>
                    <td className="site-purchase-expense-desc-cell">
                      <SiteInput
                        className="site-purchase-expense-input site-purchase-expense-name-input"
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
                    <ExpenseMoneyCell>
                      <div className="site-purchase-expense-input-row">
                        <SiteInput
                          className="site-purchase-expense-input site-purchase-expense-amount-input"
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          value={line.amountSgd ? String(line.amountSgd) : ""}
                          onChange={(e) =>
                            setCustomLines((prev) =>
                              prev.map((row, i) =>
                                i === index
                                  ? {
                                      ...row,
                                      amountSgd: parseOptionalMoney(
                                        e.target.value,
                                      ),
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
                            onClick={() => {
                              setCustomLines((prev) =>
                                prev.filter((_, i) => i !== index),
                              );
                              setCustomPrivateById((prev) => {
                                const next = { ...prev };
                                delete next[line.id];
                                return next;
                              });
                            }}
                            disabled={!canSave}
                          >
                            <Trash2 size={14} />
                          </SiteButton>
                        ) : null}
                      </div>
                    </ExpenseMoneyCell>
                    <ExpenseGstCell
                      gstEnabled={line.publicGstEnabled === true}
                      amount={pub.gst}
                      disabled={!canSave || !line.name.trim()}
                      onGstChange={(next) =>
                        setCustomLines((prev) =>
                          prev.map((row, i) =>
                            i === index
                              ? { ...row, publicGstEnabled: next }
                              : row,
                          ),
                        )
                      }
                    />
                    <ExpenseMoneyCell>
                      {formatPurchaseSgd(pub.total)}
                    </ExpenseMoneyCell>
                    {adminPrivateColumns ? (
                      <>
                        <ExpenseMoneyCell privateCost>
                          <SiteInput
                            className="site-purchase-expense-input site-purchase-expense-amount-input site-purchase-expense-private-input"
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            value={
                              customPrivateById[line.id]?.costBeforeGstSgd
                                ? String(
                                    customPrivateById[line.id].costBeforeGstSgd,
                                  )
                                : ""
                            }
                            onChange={(e) =>
                              setCustomPrivateById((prev) => ({
                                ...prev,
                                [line.id]: {
                                  ...(prev[line.id] ?? emptyPrivateLine()),
                                  costBeforeGstSgd: parseOptionalMoney(
                                    e.target.value,
                                  ),
                                },
                              }))
                            }
                            placeholder="0.00"
                            disabled={!canSave || !line.name.trim()}
                          />
                        </ExpenseMoneyCell>
                        <ExpenseGstCell
                          gstEnabled={
                            customPrivateById[line.id]?.gstEnabled === true
                          }
                          amount={privRow.gst}
                          privateCost
                          disabled={!canSave || !line.name.trim()}
                          onGstChange={(next) =>
                            setCustomPrivateById((prev) => ({
                              ...prev,
                              [line.id]: {
                                ...(prev[line.id] ?? emptyPrivateLine()),
                                gstEnabled: next,
                              },
                            }))
                          }
                        />
                        <ExpenseMoneyCell privateCost>
                          {formatPurchaseSgd(privRow.total)}
                        </ExpenseMoneyCell>
                      </>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={colCount}>
                  <SiteButton
                    type="button"
                    variant="soft"
                    onClick={() => {
                      const line = newCustomLine();
                      setCustomLines((prev) => [...prev, line]);
                      setCustomPrivateById((prev) => ({
                        ...prev,
                        [line.id]: emptyPrivateLine(),
                      }));
                    }}
                    disabled={!canSave}
                  >
                    <Plus size={14} /> Add
                  </SiteButton>
                </td>
              </tr>
              <tr className="site-purchase-expense-total-row">
                <td className="site-purchase-expense-desc-cell">
                  <strong>Grand Total</strong>
                </td>
                <ExpenseMoneyCell>
                  <strong>
                    {grandPublic == null
                      ? loadingAmount
                      : formatPurchaseSgd(grandPublic.beforeGst)}
                  </strong>
                </ExpenseMoneyCell>
                <ExpenseMoneyCell>
                  <strong>
                    {grandPublic == null
                      ? loadingAmount
                      : formatPurchaseSgd(grandPublic.gst)}
                  </strong>
                </ExpenseMoneyCell>
                <ExpenseMoneyCell>
                  <strong>
                    {grandPublic == null
                      ? loadingAmount
                      : formatPurchaseSgd(grandPublic.total)}
                  </strong>
                </ExpenseMoneyCell>
                {adminPrivateColumns ? (
                  <>
                    <ExpenseMoneyCell privateCost>
                      <strong>
                        {grandPrivate == null
                          ? loadingAmount
                          : formatPurchaseSgd(grandPrivate.beforeGst)}
                      </strong>
                    </ExpenseMoneyCell>
                    <ExpenseMoneyCell privateCost>
                      <strong>
                        {grandPrivate == null
                          ? loadingAmount
                          : formatPurchaseSgd(grandPrivate.gst)}
                      </strong>
                    </ExpenseMoneyCell>
                    <ExpenseMoneyCell privateCost>
                      <strong>
                        {grandPrivate == null
                          ? loadingAmount
                          : formatPurchaseSgd(grandPrivate.total)}
                      </strong>
                    </ExpenseMoneyCell>
                  </>
                ) : null}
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
      <span
        className="site-purchase-muted"
        style={{ marginTop: 8, display: "block" }}
      >
        Exchange rate in effect: {rate}
      </span>
    </div>
  );
}