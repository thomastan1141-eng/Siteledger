"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { SiteSpinner } from "@/components/progress/primitives";
import { isPortalClientBlockedPath } from "@/lib/portal-client";
import { usePortalClient } from "@/lib/use-portal-client";

/** Redirect portal clients away from staff-only modules (not CSS-only hiding). */
export function ClientRouteGuard({ children }: { children: React.ReactNode }) {
  const { profile, loading } = useAuth();
  const { portalClient, resolving } = usePortalClient(profile);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (loading || !profile || resolving || !portalClient) return;
    if (pathname === "/set-password" || pathname.startsWith("/set-password/")) {
      return;
    }
    if (isPortalClientBlockedPath(pathname)) {
      router.replace("/projects");
    }
  }, [loading, profile, pathname, router, portalClient, resolving]);

  if (loading || !profile || resolving) {
    return <SiteSpinner />;
  }

  if (portalClient && isPortalClientBlockedPath(pathname)) {
    return <SiteSpinner />;
  }

  return <>{children}</>;
}