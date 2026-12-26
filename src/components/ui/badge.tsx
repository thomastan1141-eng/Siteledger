"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "accent" | "success" | "warning" | "danger";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "sl-badge",
        tone === "accent" && "sl-badge--accent",
        tone === "success" && "sl-badge--success",
        className,
      )}
    >
      {children}
    </span>
  );
}