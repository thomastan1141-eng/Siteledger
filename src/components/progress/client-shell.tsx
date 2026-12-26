"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Film, Images, UserRound } from "lucide-react";
import { AppShell, type NavItem } from "@/components/ui";
import { PLATFORM_KICKER, PLATFORM_NAME } from "@/lib/constants";
import { useAuth } from "@/lib/auth-context";
import { AUTH_BYPASS } from "@/lib/demo";
import { PageWidthProvider, usePageWidthMode } from "@/lib/page-width";

const NAV: NavItem[] = [
  { href: "/client", label: "Overview", icon: Images },
  { href: "/client/gallery", label: "Media", icon: Images },
  { href: "/client/videos", label: "Videos", icon: Film },
  { href: "/client/account", label: "Account", icon: UserRound },
];

export function ProgressClientShell({ children }: { children: React.ReactNode }) {
  return (
    <PageWidthProvider>
      <ClientShellChrome>{children}</ClientShellChrome>
    </PageWidthProvider>
  );
}

function ClientShellChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { profile, logout } = useAuth();
  const widthMode = usePageWidthMode();

  return (
    <AppShell
      brandKicker={PLATFORM_KICKER}
      brandName={PLATFORM_NAME}
      brandHref="/client"
      navItems={NAV}
      dockItems={NAV.slice(0, 4)}
      activeHref={(href) =>
        href === "/client"
          ? pathname === "/client"
          : pathname === href || pathname.startsWith(`${href}/`)
      }
      userLabel={profile?.displayName}
      onLogout={() => logout()}
      mainWidth={widthMode}
      demoBanner={
        AUTH_BYPASS ? (
          <div className="sl-demo-banner">
            Client preview · <Link href="/dashboard">Back to workspace</Link>
          </div>
        ) : undefined
      }
    >
      {children}
    </AppShell>
  );
}