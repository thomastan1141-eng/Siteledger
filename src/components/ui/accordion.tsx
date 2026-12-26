"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Accordion({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn(className)}>{children}</div>;
}

export function AccordionItem({
  title,
  open,
  onToggle,
  children,
  meta,
}: {
  title: ReactNode;
  open?: boolean;
  onToggle?: () => void;
  children?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <div className="sl-accordion-item">
      <button
        type="button"
        className="sl-accordion-trigger"
        onClick={onToggle}
        aria-expanded={open}
      >
        <span style={{ flex: 1 }}>{title}</span>
        {meta}
      </button>
      {open ? <div style={{ padding: "0 14px 14px" }}>{children}</div> : null}
    </div>
  );
}