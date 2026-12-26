"use client";

import Link from "next/link";
import { ChevronDown, LogOut } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "./button";
import { cn } from "@/lib/utils";

export type NavItem = {
  href: string;
  label: string;
  icon?: LucideIcon;
};

export function TopNavigation({
  brandKicker,
  brandName,
  items,
  activeHref,
  userLabel,
  onLogout,
  brandHref = "/dashboard",
}: {
  brandKicker: string;
  brandName: string;
  items: NavItem[];
  activeHref: (href: string) => boolean;
  userLabel?: string;
  onLogout?: () => void;
  brandHref?: string;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="sl-topnav">
      <div className="sl-topnav-inner">
        <Link href={brandHref} className="sl-topnav-brand">
          <span className="sl-topnav-kicker">{brandKicker}</span>
          <span className="sl-topnav-name">{brandName}</span>
        </Link>

        <nav className="sl-topnav-links" aria-label="Main">
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="sl-topnav-link"
              data-active={activeHref(item.href)}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="sl-topnav-user">
          {userLabel ? (
            <button
              type="button"
              className="sl-topnav-user-btn"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
            >
              <span className="sl-topnav-user-label">{userLabel}</span>
              <ChevronDown size={16} strokeWidth={2} />
            </button>
          ) : null}
          {menuOpen ? (
            <div className="sl-topnav-menu" role="menu">
              {onLogout ? (
                <button
                  type="button"
                  role="menuitem"
                  className="sl-topnav-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onLogout();
                  }}
                >
                  <LogOut size={16} strokeWidth={2} />
                  Sign out
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}

export function MobileDock({
  items,
  activeHref,
}: {
  items: NavItem[];
  activeHref: (href: string) => boolean;
}) {
  return (
    <nav className="sl-mobile-dock" aria-label="Mobile">
      {items.slice(0, 4).map((item) => {
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn("sl-dock-link")}
            data-active={activeHref(item.href)}
          >
            {Icon ? <Icon size={18} strokeWidth={2} /> : null}
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}