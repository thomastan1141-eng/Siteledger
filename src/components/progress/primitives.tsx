"use client";

import Link from "next/link";
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import {
  Badge as UiBadge,
  Button,
  EmptyState,
  Input,
  PageHeader,
  Select,
  Textarea,
} from "@/components/ui";
import { cn } from "@/lib/utils";

export function SitePageHeader(props: {
  kicker?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  meta?: ReactNode;
}) {
  return <PageHeader {...props} />;
}

export function SiteSection({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="site-section sl-card sl-card--padded">
      <div className="site-section-head">
        <div>
          <h2 className="site-section-title">{title}</h2>
          {description ? (
            <p className="site-section-desc">{description}</p>
          ) : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SiteButton({
  variant = "primary",
  className,
  href,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "accent" | "ghost" | "soft";
  href?: string;
}) {
  const map = {
    primary: "primary",
    accent: "accent",
    ghost: "ghost",
    soft: "soft",
  } as const;
  return (
    <Button
      variant={map[variant]}
      className={cn("site-btn", className)}
      href={href}
      {...props}
    >
      {children}
    </Button>
  );
}

export function SiteField({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("site-field sl-field", className)}>
      <label className="site-label sl-label">{label}</label>
      {children}
    </div>
  );
}

export function SiteInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <Input className="site-input" {...props} />;
}

export function SiteTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <Textarea className="site-textarea" {...props} />;
}

export function SiteSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <Select className="site-select" {...props} />;
}

export function SitePill({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "accent" | "success" | "warning" | "danger" | "dark";
}) {
  const uiTone =
    tone === "accent"
      ? "accent"
      : tone === "success"
        ? "success"
        : "neutral";
  return (
    <UiBadge className="site-pill" tone={uiTone}>
      {children}
    </UiBadge>
  );
}

export function SiteEmpty({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return <EmptyState title={title} description={description} />;
}

export function SiteSpinner({ label = "Loading workspace…" }: { label?: string }) {
  return <div className="site-spinner">{label}</div>;
}

export function SiteStep({
  number,
  label,
}: {
  number: string;
  label: string;
}) {
  return (
    <div className="site-step">
      <span className="site-step-num">{number}</span>
      <span className="site-step-label">{label}</span>
    </div>
  );
}

/** @deprecated use SiteButton with href */
export function SiteLinkButton({
  href,
  children,
  className,
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link href={href} className={cn("site-btn site-btn-ghost", className)}>
      {children}
    </Link>
  );
}