"use client";

import { useEffect, type ReactNode } from "react";
import { useBackdropPointerDismiss } from "@/lib/hooks/use-backdrop-pointer-dismiss";
import { cn } from "@/lib/utils";

export function Modal({
  open,
  title,
  children,
  onClose,
  className,
}: {
  open: boolean;
  title?: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const backdropDismiss = useBackdropPointerDismiss(onClose);

  if (!open) return null;

  return (
    <div
      className="sl-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      {...backdropDismiss}
    >
      <div
        className={cn("sl-modal", className)}
        onClick={(e) => e.stopPropagation()}
      >
        {title ? <h2 className="sl-modal-title">{title}</h2> : null}
        {children}
      </div>
    </div>
  );
}