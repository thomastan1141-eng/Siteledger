"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Tabs({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("sl-tabs", className)} role="tablist">{children}</div>;
}

export function Tab({
  active,
  onClick,
  children,
}: {
  active?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      className="sl-tab"
      data-active={active}
      aria-selected={active}
      onClick={onClick}
    >
      {children}
    </button>
  );
}