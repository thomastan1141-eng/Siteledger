"use client";

import type { ReactNode } from "react";
import { MobileDock, TopNavigation, type NavItem } from "./top-navigation";

export function AppShell({
  children,
  demoBanner,
  navItems,
  dockItems,
  activeHref,
  brandKicker,
  brandName,
  userLabel,
  onLogout,
  brandHref,
  mainWidth,
}: {
  children: ReactNode;
  demoBanner?: ReactNode;
  navItems: NavItem[];
  dockItems?: NavItem[];
  activeHref: (href: string) => boolean;
  brandKicker: string;
  brandName: string;
  userLabel?: string;
  onLogout?: () => void;
  brandHref?: string;
  mainWidth?: string;
}) {
  return (
    <div className="sl-app">
      {demoBanner}
      <TopNavigation
        brandKicker={brandKicker}
        brandName={brandName}
        items={navItems}
        activeHref={activeHref}
        userLabel={userLabel}
        onLogout={onLogout}
        brandHref={brandHref}
      />
      <main className="sl-main" data-width={mainWidth}>
        {children}
      </main>
      {dockItems?.length ? (
        <MobileDock items={dockItems} activeHref={activeHref} />
      ) : null}
    </div>
  );
}