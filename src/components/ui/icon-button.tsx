"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function IconButton({
  className,
  title,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
  return (
    <button
      type="button"
      className={cn("sl-icon-btn sl-tooltip-host", className)}
      data-tip={title}
      title={title}
      {...props}
    >
      {children}
    </button>
  );
}