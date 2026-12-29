"use client";

import type { ReactNode } from "react";
import { formatPurchaseRmb, formatPurchaseSgd } from "@/lib/money";
import {
  purchaseCategoryShowsRmbColumns,
  type summarizeCategory,
} from "@/lib/services/purchases";
import type { PurchaseCategory } from "@/lib/types";

function SummaryMetric({
  label,
  children,
  privateCost,
}: {
  label: string;
  children: ReactNode;
  privateCost?: boolean;
}) {
  return (
    <span
      className={
        privateCost
          ? "site-purchase-summary-metric site-purchase-summary-private-cost"
          : "site-purchase-summary-metric"
      }
    >
      {label} {children}
    </span>
  );
}

export function PurchaseCategorySummaryContent({
  categoryLabel,
  category,
  summary,
  showPrivateCost,
  showRate,
  rateGroup,
}: {
  categoryLabel: string;
  category: PurchaseCategory;
  summary: ReturnType<typeof summarizeCategory>;
  showPrivateCost: boolean;
  showRate: boolean;
  rateGroup: ReactNode;
}) {
  const showRmb = purchaseCategoryShowsRmbColumns(category);

  return (
    <div className="site-purchase-summary-simple">
      <div className="site-purchase-summary-main">
        <strong>{categoryLabel}</strong>
        <span className="site-purchase-summary-metric">
          {summary.count} items
        </span>
        {showRmb ? (
          <SummaryMetric label="Total RMB">
            {formatPurchaseRmb(summary.totalRMB)}
          </SummaryMetric>
        ) : null}
        <SummaryMetric label="Total before GST">
          {formatPurchaseSgd(summary.publicSubTotalSGD)}
        </SummaryMetric>
        <SummaryMetric label="GST">
          {formatPurchaseSgd(summary.totalPublicGst)}
        </SummaryMetric>
        <SummaryMetric label="Total">
          {formatPurchaseSgd(summary.totalSGD)}
        </SummaryMetric>
        {showPrivateCost ? (
          <>
            {showRmb ? (
              <SummaryMetric label="Total Cost RMB" privateCost>
                {formatPurchaseRmb(summary.totalCostRMB)}
              </SummaryMetric>
            ) : null}
            <SummaryMetric label="Total Cost before GST" privateCost>
              {formatPurchaseSgd(summary.totalCostSgdBeforeGst)}
            </SummaryMetric>
            <SummaryMetric label="GST" privateCost>
              {formatPurchaseSgd(summary.totalGst)}
            </SummaryMetric>
            <SummaryMetric label="Total Cost" privateCost>
              {formatPurchaseSgd(summary.totalCostSGD)}
            </SummaryMetric>
          </>
        ) : null}
      </div>
      {showRate ? rateGroup : null}
    </div>
  );
}