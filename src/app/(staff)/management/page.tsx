"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  SitePageHeader,
  SiteSection,
  SiteSpinner,
} from "@/components/progress/primitives";
import { useAuth } from "@/lib/auth-context";
import { canAccessAccountManagement } from "@/lib/account-management";
import { CreateAccountTab } from "@/components/accounts/create-account-tab";
import { AccountListTab } from "@/components/accounts/account-list-tab";
import { Tab, Tabs } from "@/components/ui";

type TabId = "create" | "list";

export default function ManagementPage() {
  const { user, emailVerified, loading } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("create");
  const [listRefreshKey, setListRefreshKey] = useState(0);

  const allowed = canAccessAccountManagement(user?.email ?? null, emailVerified);

  useEffect(() => {
    if (loading) return;
    if (!allowed) router.replace("/dashboard");
  }, [loading, allowed, router]);

  if (loading || !allowed) {
    return <SiteSpinner label="Loading account management…" />;
  }

  return (
    <div>
      <SitePageHeader
        kicker="ADMINISTRATION"
        title="Account Management"
        description="Create staff and admin accounts, allocate project access, and review managed users. Only the designated account manager can use this module."
      />

      <Tabs>
        <Tab active={tab === "create"} onClick={() => setTab("create")}>
          Create New
        </Tab>
        <Tab active={tab === "list"} onClick={() => setTab("list")}>
          Account List
        </Tab>
      </Tabs>

      <SiteSection
        title={tab === "create" ? "Create New" : "Account List"}
        description={
          tab === "create"
            ? "New accounts can sign in immediately without email verification. Project staff get read-only access; project admin get editor access on allocated projects only."
            : "Passwords are never shown. Failed provisioning leaves the account disabled for recovery."
        }
      >
        {tab === "create" ? (
          <CreateAccountTab
            onCreated={() => {
              setListRefreshKey((k) => k + 1);
              setTab("list");
            }}
          />
        ) : (
          <AccountListTab refreshKey={listRefreshKey} />
        )}
      </SiteSection>
    </div>
  );
}
