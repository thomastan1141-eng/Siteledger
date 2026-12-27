"use client";

import * as React from "react";
import { months, pad, selectYear } from "@/lib/work-print-pdf/layout";
import "@/styles/work-print-month-picker.css";

export function WorkPrintMonthPicker({
  current,
  onCancel,
  onPrint,
}: {
  current: string;
  onCancel: () => void;
  onPrint: (keys: string[]) => Promise<void>;
}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const [year, setYear] = React.useState(Number(current.slice(0, 4)));
  const [keys, setKeys] = React.useState([current]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);

  async function print() {
    if (!keys.length || busy) return;
    setBusy(true);
    setError("");
    try {
      await onPrint([...keys].sort());
      onCancel();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not generate PDF. Please retry.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      className="sl-work-print"
      ref={ref}
      aria-labelledby="sl-print-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <h2 id="sl-print-heading">Print Work Calendar</h2>
      <fieldset disabled={busy}>
        <div className="year">
          <button
            type="button"
            aria-label="Previous year"
            disabled={year <= 1000}
            onClick={() => setYear(year - 1)}
          >
            ‹
          </button>
          <strong>{year}</strong>
          <button
            type="button"
            aria-label="Next year"
            disabled={year >= 9999}
            onClick={() => setYear(year + 1)}
          >
            ›
          </button>
        </div>
        <div className="months">
          {months.map((name, i) => {
            const k = `${year}-${pad(i + 1)}`;
            return (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={keys.includes(k)}
                  onChange={(e) =>
                    setKeys(
                      e.target.checked
                        ? [...keys, k]
                        : keys.filter((v) => v !== k),
                    )
                  }
                />
                {name}
              </label>
            );
          })}
        </div>
        <div className="controls">
          <button
            type="button"
            onClick={() => setKeys(selectYear(keys, year, true))}
          >
            Select All
          </button>
          <button
            type="button"
            onClick={() => setKeys(selectYear(keys, year, false))}
          >
            Clear All
          </button>
          <span>({year})</span>
        </div>
        <p aria-live="polite">
          {keys.length} selected
          {keys.some((k) => !k.startsWith(String(year)))
            ? ` · Other years: ${keys
                .filter((k) => !k.startsWith(String(year)))
                .sort()
                .join(", ")}`
            : ""}
        </p>
        {error ? <p role="alert">{error}</p> : null}
        <div className="controls end">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="generate"
            disabled={!keys.length}
            onClick={() => void print()}
          >
            {busy ? "Generating…" : "Generate PDF"}
          </button>
        </div>
      </fieldset>
    </dialog>
  );
}