"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function DataTable({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("sl-table-wrap", className)}>
      <table className="sl-table">{children}</table>
    </div>
  );
}