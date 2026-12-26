"use client";

import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Card({
  className,
  children,
  padding = true,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
  padding?: boolean;
}) {
  return (
    <div
      className={cn("sl-card", padding && "sl-card--padded", className)}
      {...props}
    >
      {children}
    </div>
  );
}