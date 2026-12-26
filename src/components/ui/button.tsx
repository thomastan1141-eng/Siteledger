"use client";

import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "accent" | "ghost" | "soft";

export function Button({
  variant = "primary",
  className,
  href,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  href?: string;
  children?: ReactNode;
}) {
  const classes = cn(
    "sl-btn",
    variant === "primary" && "sl-btn--primary",
    variant === "accent" && "sl-btn--accent",
    variant === "ghost" && "sl-btn--ghost",
    variant === "soft" && "sl-btn--soft",
    className,
  );
  if (href) {
    return (
      <Link href={href} className={classes} style={props.style}>
        {children}
      </Link>
    );
  }
  const { type = "button", ...rest } = props;
  return (
    <button type={type} className={classes} {...rest}>
      {children}
    </button>
  );
}