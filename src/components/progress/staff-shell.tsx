"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Camera,
  FolderKanban,
  HardDrive,
  LayoutGrid,
  Trash2,
  UserCog,
  UserRound,
  Users,
} from "lucide-react";
import { AppShell, type NavItem } from "@/components/ui";
import { PLATFORM_KICKER, PLATFORM_NAME } from "@/lib/constants";
import { useAuth } from "@/lib/auth-context";
import { usePortalClient } from "@/lib/use-portal-client";
import { canAccessAccountManagement } from "@/lib/account-management";
import { AUTH_BYPASS } from "@/lib/demo";
import { PageWidthProvider, usePageWidthMode } from "@/lib/page-width";

const NAV: NavItem[] = [
  { href: "/dashboard", label: "Today", icon: LayoutGrid },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/media", label: "Media", icon: Camera },
  { href: "/access", label: "Access", icon: Users },
  { href: "/projects/trash", label: "Deleted", icon: Trash2 },
  { href: "/storage", label: "Storage", icon: HardDrive },
  { href: "/account", label: "Account", icon: UserRound },
];

export function ProgressStaffShell({ children }: { children: React.ReactNode }) {
  return (
    <PageWidthProvider>
      <StaffShellChrome>{children}</StaffShellChrome>
    </PageWidthProvider>
  );
}

function StaffShellChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { profile, logout, user, emailVerified, isStaffSide } = useAuth();
  const widthMode = usePageWidthMode();
  const { portalClient, resolving } = usePortalClient(profile);
  const showManagement =
    !portalClient &&
    canAccessAccountManagement(user?.email ?? null, emailVerified);
  const clientNav = NAV.filter(
    (item) => item.href === "/projects" || item.href === "/media",
  );
  const staffNav = showManagement
    ? [...NAV, { href: "/management", label: "Management", icon: UserCog }]
    : NAV;
  const clientNavMode =
    portalClient || (resolving && !isStaffSide);
  const nav = clientNavMode ? clientNav : staffNav;
  const dock = clientNavMode ? clientNav : staffNav.slice(0, 4);

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  return (
    <AppShell
      brandKicker={PLATFORM_KICKER}
      brandName={PLATFORM_NAME}
      navItems={nav}
      dockItems={dock}
      activeHref={isActive}
      userLabel={profile?.displayName}
      onLogout={() => logout()}
      brandHref={clientNavMode ? "/projects" : "/dashboard"}
      mainWidth={widthMode}
      demoBanner={
        AUTH_BYPASS ? (
          <div className="sl-demo-banner">
            Preview mode · login off ·{" "}
            <Link href="/client">Open client portal</Link>
          </div>
        ) : undefined
      }
    >
      {children}
    </AppShell>
  );
}