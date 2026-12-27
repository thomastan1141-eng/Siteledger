"use client";

import { AuthGate } from "@/components/auth-gate";
import { ClientRouteGuard } from "@/components/client-route-guard";
import { ProgressStaffShell } from "@/components/progress/staff-shell";
import { AppCacheProvider } from "@/lib/cache/AppCacheProvider";
import { SaveToastProvider } from "@/components/ui/save-toast";

export default function StaffLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGate>
      <AppCacheProvider>
        <SaveToastProvider>
          <ClientRouteGuard>
            <ProgressStaffShell>{children}</ProgressStaffShell>
          </ClientRouteGuard>
        </SaveToastProvider>
      </AppCacheProvider>
    </AuthGate>
  );
}
