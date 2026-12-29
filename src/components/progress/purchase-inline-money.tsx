"use client";

import { type KeyboardEvent } from "react";
import {
  formatPurchaseRmb,
  formatPurchaseSgd,
  parseMoney,
} from "@/lib/money";
import type { PurchaseCurrency } from "@/lib/types";

function formatForCurrency(currency: PurchaseCurrency, value: number) {
  return currency === "SGD"
    ? formatPurchaseSgd(value)
    : formatPurchaseRmb(value);
}

export function PurchaseInlineMoney({
  currency,
  value,
  editable,
  allowEmpty,
  onCommit,
  onKeyDown,
}: {
  currency: PurchaseCurrency;
  value: number | null;
  editable: boolean;
  allowEmpty?: boolean;
  onCommit: (next: number | null) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const isEmpty =
    allowEmpty && (value == null || !Number.isFinite(value));

  if (!editable) {
    if (isEmpty) return null;
    return (
      <span className="site-purchase-money-amount">
        {formatForCurrency(currency, value as number)}
      </span>
    );
  }

  return (
    <input
      className="site-purchase-inline site-purchase-money-input"
      type="text"
      inputMode="decimal"
      autoComplete="off"
      defaultValue={isEmpty ? "" : formatForCurrency(currency, value as number)}
      key={`${currency}-${allowEmpty ? "e" : "v"}-${value ?? "empty"}`}
      onFocus={(e) => {
        if (isEmpty) {
          e.target.value = "";
        } else {
          e.target.value = String(value);
        }
        e.target.select();
      }}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        const raw = e.target.value.replace(/,/g, "").trim();
        if (allowEmpty && !raw) {
          onCommit(null);
          e.target.value = "";
          return;
        }
        const next = parseMoney(raw);
        onCommit(next);
        e.target.value = formatForCurrency(currency, next);
      }}
    />
  );
}

export function PurchaseAmountReadonly({
  currency,
  value,
  empty,
  forceSgd,
}: {
  currency: PurchaseCurrency;
  value: number;
  empty?: boolean;
  /** Public GST amounts are always shown in SGD. */
  forceSgd?: boolean;
}) {
  if (empty) return null;
  const text =
    forceSgd || currency === "SGD"
      ? formatPurchaseSgd(value)
      : formatPurchaseRmb(value);
  return <span className="site-purchase-money-amount">{text}</span>;
}