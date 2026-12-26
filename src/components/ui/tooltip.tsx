"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Tooltip({
  tip,
  children,
  className,
}: {
  tip: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("sl-tooltip-host", className)} data-tip={tip} title={tip}>
      {children}
    </span>
  );
}