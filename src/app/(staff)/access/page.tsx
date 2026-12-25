"use client";

import { FormEvent, useEffect, useId, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  SiteButton,
  SiteField,
  SiteInput,
  SitePageHeader,
  SiteSection,
  SiteSelect,
  SiteSpinner,
} from "@/components/progress/primitives";
import { useAuth } from "@/lib/auth-context";
import { fetchMyProjects, type MyProject } from "@/lib/services/projects";
import {
  listWorkspaceInvitations,
  revokeInvitation,
  revokeMemberAccess,
  shareProjectAccess,
  type PendingInvitationSummary,
  type WorkspaceMemberSummary,
} from "@/lib/services/invites";
import { permissionsForPreset } from "@/lib/permissions";
import type {
  ColleaguePermissions,
  ColleaguePreset,
  InviteType,
} from "@/lib/types";
import { getProjectDisplayTitle } from "@/lib/utils";
import { generateTemporaryPassword } from "@/lib/session";

// New shares are limited to the three current presets — CUSTOM stays
// readable for historical records only, never selectable here.
const SHARE_PRESETS: ColleaguePreset[] = ["VIEW_ONLY", "UPDATE_PROGRESS", "EDITOR"];

type FormState = {
  inviteType: InviteType;
  inviteeDisplayName: string;
  inviteeEmail: string;
  projectId: string;
  colleaguePreset: ColleaguePreset;
  permissions: ColleaguePermissions;
  temporaryPassword: string;
};

function emptyForm(projectId = ""): FormState {
  return {
    inviteType: "CLIENT",
    inviteeDisplayName: "",
    inviteeEmail: "",
    projectId,
    colleaguePreset: "VIEW_ONLY",
    permissions: permissionsForPreset("VIEW_ONLY"),
    temporaryPassword: "",
  };
}

export default function ProjectAccessPage() {
  const { profile } = useAuth();
  const searchParams = useSearchParams();
  const formKey = useId();
  const [formInstance, setFormInstance] = useState(0);
  // Access management lists only Projects created by the current USER.
  const [projects, setProjects] = useState<MyProject[]>([]);
  const [members, setMembers] = useState<WorkspaceMemberSummary[]>([]);
  const [pendingInvitations, setPendingInvitations] = useState<
    PendingInvitationSummary[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const initialProjectId = searchParams.get("projectId") || "";
  const [form, setForm] = useState<FormState>(() =>
    emptyForm(initialProjectId),
  );

  const filteredMembers = useMemo(() => {
    if (!form.projectId) return members;
    return members.filter((m) => m.projectId === form.projectId);
  }, [members, form.projectId]);

  async function reload() {
    const [projectList, invites] = await Promise.all([
      fetchMyProjects(),
      listWorkspaceInvitations(),
    ]);
    setProjects(projectList.filter((p) => p.isOwner));
    setMembers(invites.members);
    setPendingInvitations(invites.pendingInvitations);
  }

  useEffect(() => {
    if (!profile?.uid) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async access reload
    setLoading(true);
    void reload().finally(() => setLoading(false));
  }, [profile?.uid]);

  useEffect(() => {
    const fromQuery = searchParams.get("projectId") || "";
    if (!fromQuery) return;
    setForm((prev) =>
      prev.projectId === fromQuery ? prev : { ...prev, projectId: fromQuery },
    );
  }, [searchParams]);

  if (loading) return <SiteSpinner />;

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function onPresetChange(preset: ColleaguePreset) {
    setForm((prev) => ({
      ...prev,
      colleaguePreset: preset,
      permissions: permissionsForPreset(preset),
    }));
  }

  function resetForm(keepProjectId = true) {
    setForm(emptyForm(keepProjectId ? form.projectId : ""));
    setFormInstance((n) => n + 1);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");
    if (!form.projectId) {
      setError("Select a project before sharing.");
      return;
    }
    const project = projects.find((p) => p.id === form.projectId);
    const projectWorkspaceId = project?.workspaceId || project?.companyId || "";
    if (!projectWorkspaceId) {
      setError("Workspace is not ready yet. Refresh the page and try again.");
      return;
    }
    if (!form.inviteeEmail.trim()) {
      setError(
        form.inviteType === "CLIENT"
          ? "Enter the client email address."
          : "Enter the colleague's registered email address.",
      );
      return;
    }
    if (form.inviteType === "CLIENT" && form.temporaryPassword.trim().length < 6) {
      setError("Enter a temporary password of at least 6 characters for the client.");
      return;
    }
    setBusy(true);
    try {
      const result = await shareProjectAccess({
        workspaceId: projectWorkspaceId,
        projectId: form.projectId,
        inviteType: form.inviteType,
        email: form.inviteeEmail,
        displayName: form.inviteeDisplayName,
        colleaguePreset:
          form.inviteType === "COLLEAGUE" ? form.colleaguePreset : undefined,
        temporaryPassword:
          form.inviteType === "CLIENT" ? form.temporaryPassword.trim() : undefined,
      });
      const projectTitle = getProjectDisplayTitle(project) || "Project";
      setSuccess(
        result.alreadyShared
          ? `${result.email} already has access to ${projectTitle}.`
          : form.inviteType === "CLIENT"
            ? `Created client access for ${result.email} on ${projectTitle}. Share the temporary password securely; they must set a new password on first login.`
            : `Shared ${projectTitle} with ${result.email}. Access is active immediately.`,
      );
      resetForm(true);
      await reload();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We could not share this project. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  function workspaceIdForProject(projectId: string) {
    const project = projects.find((p) => p.id === projectId);
    return project?.workspaceId || project?.companyId || "";
  }

  async function onRevokeInvitation(invite: PendingInvitationSummary) {
    const projectWorkspaceId = workspaceIdForProject(invite.projectId);
    if (!projectWorkspaceId) return;
    if (!confirm(`Revoke the legacy invitation to ${invite.email}?`)) return;
    setRowBusyId(invite.id);
    try {
      await revokeInvitation({
        workspaceId: projectWorkspaceId,
        projectId: invite.projectId,
        invitationId: invite.id,
      });
      await reload();
    } catch (err) {
      alert(
        err instanceof Error ? err.message : "We could not revoke this invitation.",
      );
    } finally {
      setRowBusyId(null);
    }
  }

  async function onRevokeMember(member: WorkspaceMemberSummary) {
    const projectWorkspaceId = workspaceIdForProject(member.projectId);
    if (!projectWorkspaceId) return;
    if (!confirm(`Remove access for ${member.displayName || member.email}?`))
      return;
    setRowBusyId(member.uid + member.projectId);
    try {
      await revokeMemberAccess({
        workspaceId: projectWorkspaceId,
        projectId: member.projectId,
        uid: member.uid,
      });
      await reload();
    } catch (err) {
      alert(err instanceof Error ? err.message : "We could not revoke this access.");
    } finally {
      setRowBusyId(null);
    }
  }

  const clients = filteredMembers.filter((m) => m.memberType === "CLIENT");
  const colleagues = filteredMembers.filter(
    (m) => m.memberType === "COLLEAGUE" || m.memberType === "COMPANY_MEMBER",
  );
  return (
    <div>
      <SitePageHeader
        kicker="ACCESS CONTROL"
        title="Project Access"
        description="Share a project with a colleague’s existing account, or create a client login with a temporary password they must change on first sign-in."
      />

      {!projects.length ? (
        <section className="site-section" style={{ maxWidth: 560 }}>
          <h2 className="site-section-title">Create a project first</h2>
          <p className="site-section-desc">
            Sharing must be attached to a project.
          </p>
          <SiteButton href="/projects/new" variant="accent">
            Create project
          </SiteButton>
        </section>
      ) : (
        <form
          key={`${formKey}-${formInstance}`}
          autoComplete="off"
          onSubmit={onSubmit}
          style={{
            display: "grid",
            gap: 14,
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            maxWidth: 720,
            marginBottom: 40,
          }}
        >
          <div style={{ gridColumn: "1 / -1", display: "flex", gap: 10 }}>
            <button
              type="button"
              className="site-choice"
              data-active={form.inviteType === "CLIENT"}
              onClick={() => set("inviteType", "CLIENT")}
              style={{ flex: 1 }}
            >
              <div>
                <strong>Client</strong>
                <span>Share with a homeowner for this project only.</span>
              </div>
            </button>
            <button
              type="button"
              className="site-choice"
              data-active={form.inviteType === "COLLEAGUE"}
              onClick={() => set("inviteType", "COLLEAGUE")}
              style={{ flex: 1 }}
            >
              <div>
                <strong>Colleague</strong>
                <span>Share with a teammate for this project only.</span>
              </div>
            </button>
          </div>

          <SiteField label="Display name (optional)">
            <SiteInput
              name="inviteeDisplayName"
              autoComplete="off"
              value={form.inviteeDisplayName}
              onChange={(e) => set("inviteeDisplayName", e.target.value)}
            />
          </SiteField>
          <SiteField
            label={form.inviteType === "CLIENT" ? "Client email" : "Registered email"}
          >
            <SiteInput
              type="email"
              name="inviteeEmail"
              autoComplete="off"
              value={form.inviteeEmail}
              onChange={(e) => set("inviteeEmail", e.target.value)}
              required
            />
          </SiteField>

          {form.inviteType === "CLIENT" ? (
            <SiteField label="Temporary password">
              <div style={{ display: "flex", gap: 8 }}>
                <SiteInput
                  type="text"
                  name="temporaryPassword"
                  autoComplete="new-password"
                  value={form.temporaryPassword}
                  onChange={(e) => set("temporaryPassword", e.target.value)}
                  required
                  minLength={6}
                  style={{ flex: 1 }}
                  placeholder="At least 6 characters"
                />
                <SiteButton
                  type="button"
                  variant="ghost"
                  onClick={() =>
                    set("temporaryPassword", generateTemporaryPassword())
                  }
                >
                  Generate
                </SiteButton>
              </div>
            </SiteField>
          ) : null}

          <div style={{ gridColumn: "1 / -1" }}>
            <SiteField label="Assign to project *">
              <SiteSelect
                name="projectId"
                autoComplete="off"
                value={form.projectId}
                onChange={(e) => set("projectId", e.target.value)}
                required
              >
                <option value="" disabled>
                  Select a project
                </option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {getProjectDisplayTitle(p)}
                  </option>
                ))}
              </SiteSelect>
            </SiteField>
          </div>

          {form.inviteType === "COLLEAGUE" ? (
            <div style={{ gridColumn: "1 / -1" }}>
              <SiteField label="Access level">
                <SiteSelect
                  name="colleaguePreset"
                  autoComplete="off"
                  value={form.colleaguePreset}
                  onChange={(e) =>
                    onPresetChange(e.target.value as ColleaguePreset)
                  }
                >
                  {SHARE_PRESETS.map((preset) => (
                    <option key={preset} value={preset}>
                      {preset === "VIEW_ONLY"
                        ? "Viewer"
                        : preset === "UPDATE_PROGRESS"
                          ? "Update progress"
                          : "Editor"}
                    </option>
                  ))}
                </SiteSelect>
              </SiteField>
            </div>
          ) : null}

          {error ? (
            <p style={{ gridColumn: "1 / -1", color: "var(--site-danger)" }}>
              {error}
            </p>
          ) : null}
          {success ? (
            <p style={{ gridColumn: "1 / -1", color: "var(--site-text-secondary)" }}>
              {success}
            </p>
          ) : null}
          <div style={{ gridColumn: "1 / -1" }}>
            <SiteButton
              type="submit"
              variant="accent"
              disabled={busy}
              style={{ width: "100%", maxWidth: 280 }}
            >
              {busy ? "Sharing…" : "Share"}
            </SiteButton>
          </div>
        </form>
      )}

      <MemberList
        title="Clients"
        emptyLabel="No clients shared yet."
        members={clients}
        busyId={rowBusyId}
        onRevoke={onRevokeMember}
        showPasswordStatus
      />
      <MemberList
        title="Colleagues"
        emptyLabel="No colleagues shared yet."
        members={colleagues}
        busyId={rowBusyId}
        onRevoke={onRevokeMember}
      />

      {pendingInvitations.length ? (
        <SiteSection
          title="Legacy pending invitations"
          description="Old invitation links no longer grant access. Revoke them to clean up."
        >
          {pendingInvitations.map((invite) => (
            <div
              key={invite.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 12,
                padding: "14px 0",
                borderBottom: "1px solid var(--site-border)",
                flexWrap: "wrap",
              }}
            >
              <div>
                <div style={{ fontWeight: 650 }}>
                  {invite.displayName || invite.email}
                </div>
                <div style={{ fontSize: 13, color: "var(--site-text-secondary)" }}>
                  {invite.email}
                  <br />
                  {invite.inviteType === "CLIENT" ? "Client" : "Colleague"}
                  {invite.colleaguePreset ? ` · ${invite.colleaguePreset}` : ""} ·{" "}
                  {invite.projectTitle}
                </div>
              </div>
              <SiteButton
                type="button"
                variant="ghost"
                disabled={rowBusyId === invite.id}
                onClick={() => void onRevokeInvitation(invite)}
              >
                {rowBusyId === invite.id ? "Revoking…" : "Revoke"}
              </SiteButton>
            </div>
          ))}
        </SiteSection>
      ) : null}
    </div>
  );
}

function MemberList({
  title,
  emptyLabel,
  members,
  busyId,
  onRevoke,
  showPasswordStatus = false,
}: {
  title: string;
  emptyLabel: string;
  members: WorkspaceMemberSummary[];
  busyId: string | null;
  onRevoke: (member: WorkspaceMemberSummary) => Promise<void>;
  showPasswordStatus?: boolean;
}) {
  return (
    <section className="site-section">
      <h2 className="site-section-title">{title}</h2>
      {members.map((member) => {
        const rowKey = member.uid + member.projectId;
        return (
          <div
            key={rowKey}
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 12,
              padding: "14px 0",
              borderBottom: "1px solid var(--site-border)",
              flexWrap: "wrap",
            }}
          >
            <div>
              <div style={{ fontWeight: 650 }}>
                {member.displayName || member.email}
              </div>
              <div style={{ fontSize: 13, color: "var(--site-text-secondary)" }}>
                {member.email}
                <br />
                Project: {member.projectTitle}
                {member.permissionPreset ? ` · ${member.permissionPreset}` : ""}
                <br />
                Access status: {member.status === "ACTIVE" ? "Active" : member.status}
                {showPasswordStatus ? (
                  <>
                    <br />
                    Temporary password:{" "}
                    {member.mustChangePassword
                      ? "Pending first login change"
                      : "Updated by client"}
                  </>
                ) : null}
              </div>
            </div>
            <SiteButton
              type="button"
              variant="ghost"
              disabled={busyId === rowKey}
              onClick={() => void onRevoke(member)}
            >
              {busyId === rowKey ? "Removing…" : "Remove access"}
            </SiteButton>
          </div>
        );
      })}
      {!members.length ? (
        <p style={{ color: "var(--site-text-secondary)", fontSize: 14 }}>
          {emptyLabel}
        </p>
      ) : null}
    </section>
  );
}
