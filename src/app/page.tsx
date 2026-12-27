"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { AUTH_BYPASS } from "@/lib/demo";
import { resolvePortalClientForProfile } from "@/lib/use-portal-client";
import { SiteSpinner } from "@/components/progress/primitives";

export default function HomePage() {
  const { loading, profile } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (AUTH_BYPASS) {
      router.replace("/dashboard");
      return;
    }
    if (loading) return;
    if (!profile) {
      router.replace("/login");
      return;
    }
    let cancelled = false;
    (async () => {
      const client = await resolvePortalClientForProfile(profile);
      if (!cancelled) {
        router.replace(client ? "/projects" : "/dashboard");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loading, profile, router]);

  return <SiteSpinner label="Opening site progress…" />;
}
