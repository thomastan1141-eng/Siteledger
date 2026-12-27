"use client";

import { useCallback, useEffect, useState } from "react";
import { SiteButton, SiteSelect, SiteSpinner } from "@/components/progress/primitives";
import { formatCreatedDateLabel } from "@/lib/account-name";
import {
  fetchManagedAccounts,
  deleteManagedAccountViaApi,
  updateManagedAccountRoleViaApi,
  updateManagedAccountStatusViaApi,
  type ManagedAccountRole,
  type ManagedAccountSummary,
} from "@/lib/services/admin-users";
import { DeleteAccountDialog } from "@/components/accounts/delete-account-dialog";
import {
  InlineSaveFeedback,
  useInlineSaveFeedback,
} from "@/components/ui/inline-save-feedback";
import { useAuth } from "@/lib/auth-context";
import {
  cachedManagedAccounts,
  invalidateManagementCache,
  peekCachedManagedAccounts,
} from "@/lib/cache/cached-data";

type EditField = "role" | "status" | null;

export function AccountListTab({ refreshKey }: { refreshKey: number }) {
  const { profile } = useAuth();
  const [accounts, setAccounts] = useState<ManagedAccountSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [editingField, setEditingField] = useState<EditField>(null);
  const [draftRole, setDraftRole] = useState<ManagedAccountRole>("staff");
  const [draftActive, setDraftActive] = useState(true);
  const [rowBusyUid, setRowBusyUid] = useState<string | null>(null);
  const [rowError, setRowError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ManagedAccountSummary | null>(
    null,
  );
  const [deleteError, setDeleteError] = useState("");
  const accountSaveFeedback = useInlineSaveFeedback();

  const reload = useCallback(async () => {
    if (!profile?.uid) return;
    const cached = peekCachedManagedAccounts(profile.uid);
    if (!cached?.data?.length) setLoading(true);
    setError("");
    try {
      const list = await cachedManagedAccounts(profile.uid);
      setAccounts(list);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load accounts.",
      );
    } finally {
      setLoading(false);
    }
  }, [profile?.uid]);

  useEffect(() => {
    if (!profile?.uid) return;
    let cancelled = false;
    const cached = peekCachedManagedAccounts(profile.uid);
    if (cached?.data?.length) {
      setAccounts(cached.data);
      setLoading(false);
    }
    if (refreshKey > 0) invalidateManagementCache(profile.uid);
    void (async () => {
      setError("");
      try {
        const list = await cachedManagedAccounts(profile.uid);
        if (!cancelled) setAccounts(list);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not load accounts.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshKey, profile?.uid]);

  function beginEdit(account: ManagedAccountSummary, field: EditField) {
    if (rowBusyUid) return;
    setEditingUid(account.uid);
    setEditingField(field);
    setRowError("");
    if (field === "role") setDraftRole(account.role);
    if (field === "status") {
      setDraftActive(account.statusLabel === "Active");
    }
  }

  function cancelEdit() {
    if (rowBusyUid) return;
    setEditingUid(null);
    setEditingField(null);
    setRowError("");
  }

  async function saveRole(account: ManagedAccountSummary) {
    if (rowBusyUid) return;
    if (draftRole === account.role) {
      accountSaveFeedback.reportNoChanges();
      return;
    }
    accountSaveFeedback.startSaving();
    setRowBusyUid(account.uid);
    setRowError("");
    try {
      const updated = await updateManagedAccountRoleViaApi(account.uid, draftRole);
      setAccounts((prev) =>
        prev.map((row) => (row.uid === updated.uid ? updated : row)),
      );
      accountSaveFeedback.reportSuccess();
      cancelEdit();
    } catch (err) {
      setRowError(
        err instanceof Error ? err.message : "Could not update role.",
      );
      accountSaveFeedback.reportError();
    } finally {
      setRowBusyUid(null);
    }
  }

  async function saveStatus(account: ManagedAccountSummary) {
    if (rowBusyUid) return;
    const currentActive = account.statusLabel === "Active";
    if (draftActive === currentActive) {
      accountSaveFeedback.reportNoChanges();
      return;
    }
    accountSaveFeedback.startSaving();
    setRowBusyUid(account.uid);
    setRowError("");
    try {
      const updated = await updateManagedAccountStatusViaApi(
        account.uid,
        draftActive,
      );
      setAccounts((prev) =>
        prev.map((row) => (row.uid === updated.uid ? updated : row)),
      );
      accountSaveFeedback.reportSuccess();
      cancelEdit();
    } catch (err) {
      setRowError(
        err instanceof Error ? err.message : "Could not update status.",
      );
      accountSaveFeedback.reportError();
    } finally {
      setRowBusyUid(null);
    }
  }

  async function confirmDelete(confirmEmail: string) {
    if (!deleteTarget || rowBusyUid) return;
    setRowBusyUid(deleteTarget.uid);
    setDeleteError("");
    try {
      await deleteManagedAccountViaApi(deleteTarget.uid, confirmEmail);
      setDeleteTarget(null);
      await reload();
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Could not delete this account.",
      );
    } finally {
      setRowBusyUid(null);
    }
  }

  if (loading) return <SiteSpinner label="Loading accounts…" />;

  if (error) {
    return (
      <p style={{ color: "var(--site-danger)", fontSize: 14 }}>{error}</p>
    );
  }

  if (accounts.length === 0) {
    return (
      <p style={{ fontSize: 14, color: "var(--site-text-secondary)" }}>
        No managed accounts yet.
      </p>
    );
  }

  return (
    <div style={{ overflowX: "auto" }}>
      <table
        style={{
          width: "100%",
          borderCollapse: "collapse",
          fontSize: 14,
        }}
      >
        <thead>
          <tr
            style={{
              textAlign: "left",
              borderBottom: "1px solid var(--site-border)",
            }}
          >
            <th style={{ padding: "10px 8px" }}>Created Date</th>
            <th style={{ padding: "10px 8px" }}>Name</th>
            <th style={{ padding: "10px 8px" }}>Address</th>
            <th style={{ padding: "10px 8px" }}>Role</th>
            <th style={{ padding: "10px 8px" }}>Status</th>
            <th style={{ padding: "10px 8px" }} />
          </tr>
        </thead>
        <tbody>
          {accounts.map((account) => {
            const isEditing = editingUid === account.uid;
            const isBusy = rowBusyUid === account.uid;
            const statusEditable =
              account.statusLabel === "Active" ||
              account.statusLabel === "Inactive";
            return (
              <tr
                key={account.uid}
                style={{ borderBottom: "1px solid var(--site-border)" }}
              >
                <td style={{ padding: "12px 8px", verticalAlign: "top" }}>
                  {formatCreatedDateLabel(account.createdAt)}
                </td>
                <td style={{ padding: "12px 8px", verticalAlign: "top" }}>
                  <div>{account.nameLabel}</div>
                  <div
                    style={{
                      fontSize: 12,
                      color: "var(--site-text-secondary)",
                      marginTop: 4,
                    }}
                  >
                    {account.email}
                  </div>
                </td>
                <td style={{ padding: "12px 8px", verticalAlign: "top" }}>
                  {account.allocatedProjects.length === 0
                    ? "未分配"
                    : account.allocatedProjects.map((project) => (
                        <div key={`${project.workspaceId}/${project.projectId}`}>
                          {project.address || project.projectId}
                        </div>
                      ))}
                </td>
                <td style={{ padding: "12px 8px", verticalAlign: "top" }}>
                  {isEditing && editingField === "role" ? (
                    <div style={{ display: "grid", gap: 8 }}>
                      <SiteSelect
                        value={draftRole}
                        disabled={isBusy}
                        onChange={(e) =>
                          setDraftRole(e.target.value as ManagedAccountRole)
                        }
                      >
                        <option value="admin">admin</option>
                        <option value="staff">staff</option>
                        <option value="client">client</option>
                      </SiteSelect>
                      <div
                        style={{
                          display: "flex",
                          gap: 8,
                          flexWrap: "wrap",
                          alignItems: "flex-start",
                        }}
                      >
                        <InlineSaveFeedback
                          visual={
                            editingField === "role"
                              ? accountSaveFeedback.visual
                              : "idle"
                          }
                        >
                          <SiteButton
                            type="button"
                            variant="accent"
                            disabled={isBusy}
                            onClick={() => void saveRole(account)}
                          >
                            {isBusy ? "Saving…" : "Save"}
                          </SiteButton>
                        </InlineSaveFeedback>
                        <SiteButton
                          type="button"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={cancelEdit}
                        >
                          Cancel
                        </SiteButton>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => beginEdit(account, "role")}
                      disabled={Boolean(rowBusyUid)}
                      style={{
                        border: "none",
                        background: "transparent",
                        padding: 0,
                        color: "var(--site-text)",
                        cursor: rowBusyUid ? "not-allowed" : "pointer",
                        textDecoration: "underline",
                        textUnderlineOffset: 3,
                      }}
                    >
                      {account.role}
                    </button>
                  )}
                  {isEditing &&
                  editingUid === account.uid &&
                  editingField === "role" &&
                  rowError ? (
                    <div
                      style={{
                        color: "var(--site-danger)",
                        fontSize: 12,
                        marginTop: 6,
                      }}
                    >
                      {rowError}
                    </div>
                  ) : null}
                </td>
                <td style={{ padding: "12px 8px", verticalAlign: "top" }}>
                  {isEditing && editingField === "status" ? (
                    <div style={{ display: "grid", gap: 8 }}>
                      <SiteSelect
                        value={draftActive ? "active" : "inactive"}
                        disabled={isBusy}
                        onChange={(e) =>
                          setDraftActive(e.target.value === "active")
                        }
                      >
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                      </SiteSelect>
                      <div
                        style={{
                          display: "flex",
                          gap: 8,
                          flexWrap: "wrap",
                          alignItems: "flex-start",
                        }}
                      >
                        <InlineSaveFeedback
                          visual={
                            editingField === "status"
                              ? accountSaveFeedback.visual
                              : "idle"
                          }
                        >
                          <SiteButton
                            type="button"
                            variant="accent"
                            disabled={isBusy}
                            onClick={() => void saveStatus(account)}
                          >
                            {isBusy ? "Saving…" : "Save"}
                          </SiteButton>
                        </InlineSaveFeedback>
                        <SiteButton
                          type="button"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={cancelEdit}
                        >
                          Cancel
                        </SiteButton>
                      </div>
                    </div>
                  ) : statusEditable ? (
                    <button
                      type="button"
                      onClick={() => beginEdit(account, "status")}
                      disabled={Boolean(rowBusyUid)}
                      style={{
                        border: "none",
                        background: "transparent",
                        padding: 0,
                        color: "var(--site-text)",
                        cursor: rowBusyUid ? "not-allowed" : "pointer",
                        textDecoration: "underline",
                        textUnderlineOffset: 3,
                      }}
                    >
                      {account.statusLabel}
                    </button>
                  ) : (
                    <span>{account.statusLabel}</span>
                  )}
                  {isEditing &&
                  editingUid === account.uid &&
                  editingField === "status" &&
                  rowError ? (
                    <div
                      style={{
                        color: "var(--site-danger)",
                        fontSize: 12,
                        marginTop: 6,
                      }}
                    >
                      {rowError}
                    </div>
                  ) : null}
                </td>
                <td style={{ padding: "12px 8px", verticalAlign: "top" }}>
                  <SiteButton
                    type="button"
                    variant="ghost"
                    disabled={Boolean(rowBusyUid)}
                    onClick={() => {
                      setDeleteError("");
                      setDeleteTarget(account);
                    }}
                  >
                    Delete
                  </SiteButton>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {deleteTarget ? (
        <DeleteAccountDialog
          account={deleteTarget}
          busy={rowBusyUid === deleteTarget.uid}
          error={deleteError}
          onCancel={() => {
            if (rowBusyUid) return;
            setDeleteTarget(null);
            setDeleteError("");
          }}
          onConfirm={confirmDelete}
        />
      ) : null}
    </div>
  );
}
