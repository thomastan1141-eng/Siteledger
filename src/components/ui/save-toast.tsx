"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

type ToastKind = "success" | "error";

type ToastState = {
  message: string;
  kind: ToastKind;
} | null;

type SaveToastContextValue = {
  showSaveSuccess: () => void;
  showSaveError: () => void;
  /** Same global toast UI; does not alter success/error helpers. */
  showSaveInfo: (message: string) => void;
};

const SaveToastContext = createContext<SaveToastContextValue | null>(null);

export function SaveToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState>(null);

  const show = useCallback((message: string, kind: ToastKind) => {
    setToast({ message, kind });
    window.setTimeout(() => setToast(null), 3000);
  }, []);

  const value = useMemo(
    () => ({
      showSaveSuccess: () =>
        show("✓ Changes saved successfully.", "success"),
      showSaveError: () =>
        show("Unable to save changes. Please try again.", "error"),
      showSaveInfo: (message: string) => show(message, "success"),
    }),
    [show],
  );

  return (
    <SaveToastContext.Provider value={value}>
      {children}
      {toast ? (
        <div
          className="sl-save-toast"
          role="status"
          data-kind={toast.kind}
          aria-live="polite"
        >
          {toast.message}
        </div>
      ) : null}
    </SaveToastContext.Provider>
  );
}

export function useSaveToast() {
  const ctx = useContext(SaveToastContext);
  if (!ctx) {
    throw new Error("useSaveToast requires SaveToastProvider");
  }
  return ctx;
}