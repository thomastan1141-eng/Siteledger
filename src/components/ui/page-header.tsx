"use client";

import type { ReactNode } from "react";

export function PageHeader({
  kicker,
  title,
  description,
  action,
  meta,
}: {
  kicker?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <header className="sl-page-header">
      <div>
        {kicker ? <div className="sl-page-kicker">{kicker}</div> : null}
        <h1 className="sl-page-title">{title}</h1>
        {meta}
        {description ? <p className="sl-page-desc">{description}</p> : null}
      </div>
      {action}
    </header>
  );
}