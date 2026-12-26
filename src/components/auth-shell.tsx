"use client";

import Link from "next/link";
import { Card } from "@/components/ui";
import { PLATFORM_KICKER, PLATFORM_NAME } from "@/lib/constants";

export function AuthShell({
  title,
  description,
  children,
}: {
  title?: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="site-app"
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 24,
      }}
    >
      <div style={{ width: "100%", maxWidth: 420 }}>
        <div style={{ marginBottom: 20 }}>
          <Link href="/login" style={{ textDecoration: "none", color: "inherit" }}>
            <div className="sl-page-kicker">{PLATFORM_KICKER}</div>
            <h1 className="sl-page-title" style={{ marginTop: 6 }}>
              {PLATFORM_NAME}
            </h1>
          </Link>
          {title ? (
            <h2
              style={{
                margin: "16px 0 0",
                fontSize: 18,
                fontWeight: 650,
                letterSpacing: "-0.02em",
              }}
            >
              {title}
            </h2>
          ) : null}
          {description ? (
            <p className="sl-page-desc" style={{ marginTop: title ? 6 : 12 }}>
              {description}
            </p>
          ) : null}
        </div>
        <Card>{children}</Card>
      </div>
    </div>
  );
}