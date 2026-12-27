"use client";

import { FormEvent, useEffect, useId, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  SiteField,
  SiteInput,
  SiteSpinner,
} from "@/components/progress/primitives";
import {
  Accordion,
  AccordionItem,
  Button,
  ConfirmDialog,
  IconButton,
  Modal,
  PageHeader,
  Select,
} from "@/components/ui";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { fetchMyProjects, type MyProject } from "@/lib/services/projects";
import {
  cachedWorkspaceInvitations,
  invalidateAccessCache,
  peekCachedWorkspaceInvitations,
} from "@/lib/cache/cached-data";
import {
  getAccessUiSession,
  setAccessUiSession,
} from "@/lib/cache/access-ui-session";
import {
  revokeInvitation,
  revokeMemberAccess,
  removeAccessMember,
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

const SHARE_PRESETS: ColleaguePreset[] = [
  "VIEW_ONLY",
  "UPDATE_PROGRESS",
  "EDITOR",
];

/** Default temp password for new client accounts (create flow only). */
const DEFAULT_CLIENT_TEMPORARY_PASSWORD = "A12345678";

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
    temporaryPassword: DEFAULT_CLIENT_TEMPORARY_PASSWORD,
  };
}

type GroupedAccessUser = {
  uid: string;
  displayName: string | null;
  email: string;
  isClient: boolean;
  memberships: WorkspaceMemberSummary[];
};

function groupMembersByUid(
  members: WorkspaceMemberSummary[],
  isClient: boolean,
): GroupedAccessUser[] {
  const map = new Map<string, GroupedAccessUser>();
  for (const m of members) {
    let group = map.get(m.uid);
    if (!group) {
      group = {
        uid: m.uid,
        displayName: m.displayName,
        email: m.email,
        isClient,
        memberships: [],
      };
      map.set(m.uid, group);
    }
    group.memberships.push(m);
    if (!group.displayName && m.displayName) group.displayName = m.displayName;
  }
  return [...map.values()].sort((a, b) =>
    (a.displayName || a.email).localeCompare(b.displayName || b.email),
  );
}

function permissionLabel(preset: string | null): string {
  if (!preset || preset === "CLIENT") return "Client (view-only)";
  if (preset === "VIEW_ONLY" || preset === "VIEWER") return "Viewer";
  if (preset === "UPDATE_PROGRESS") return "Update progress";
  if (preset === "EDITOR") return "Editor";
  if (preset === "CUSTOM") return "Custom";
  return preset;
}

function Chevron({ open }: { open?: boolean }) {
  return (
    <span
      aria-hidden
      style={{
        display: "inline-block",
        marginRight: 6,
        transform: open ? "rotate(90deg)" : "rotate(0deg)",
        transition: "transform 0.15s ease",
      }}
    >
      ▶
    </span>
  );
}

export default function ProjectAccessPage() {
  const { profile } = useAuth();
  const searchParams = useSearchParams();
  const formKey = useId();
  const [formInstance, setFormInstance] = useState(0);
  const [projects, setProjects] = useState<MyProject[]>([]);
  const [members, setMembers] = useState<WorkspaceMemberSummary[]>([]);
  const [pendingInvitations, setPendingInvitations] = useState<
    PendingInvitationSummary[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [shareBusy, setShareBusy] = useState(false);
  const [assignBusy, setAssignBusy] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [assignUser, setAssignUser] = useState<GroupedAccessUser | null>(null);
  const [assignProjectId, setAssignProjectId] = useState("");
  const [assignPreset, setAssignPreset] = useState<ColleaguePreset>("VIEW_ONLY");
  const accessUiInit = profile?.uid ? getAccessUiSession(profile.uid) : undefined;
  const [clientsSectionOpen, setClientsSectionOpen] = useState(
    accessUiInit?.clientsSectionOpen ?? false,
  );
  const [colleaguesSectionOpen, setColleaguesSectionOpen] = useState(
    accessUiInit?.colleaguesSectionOpen ?? false,
  );
  const [expandedUserKeys, setExpandedUserKeys] = useState<
    Record<string, boolean>
  >(accessUiInit?.expandedUserKeys ?? {});
  const [showClientTempPassword, setShowClientTempPassword] = useState(false);
  const [removeMemberUser, setRemoveMemberUser] =
    useState<GroupedAccessUser | null>(null);
  const [removeMemberBusy, setRemoveMemberBusy] = useState(false);

  const initialProjectId = searchParams.get("projectId") || "";
  const [form, setForm] = useState<FormState>(() =>
    emptyForm(initialProjectId),
  );

  const clients = useMemo(
    () =>
      groupMembersByUid(
        members.filter((m) => m.memberType === "CLIENT"),
        true,
      ),
    [members],
  );

  const colleagues = useMemo(
    () =>
      groupMembersByUid(
        members.filter(
          (m) => m.memberType === "COLLEAGUE" || m.memberType === "COMPANY_MEMBER",
        ),
        false,
      ),
    [members],
  );

  async function reload(options?: { force?: boolean }) {
    if (!profile?.uid) return;
    if (options?.force) invalidateAccessCache(profile.uid);
    const [projectList, invites] = await Promise.all([
      fetchMyProjects(),
      cachedWorkspaceInvitations(profile.uid),
    ]);
    setProjects(projectList.filter((p) => p.isOwner));
    setMembers(invites.members);
    setPendingInvitations(invites.pendingInvitations);
  }

  useEffect(() => {
    if (!profile?.uid) return;
    const cached = peekCachedWorkspaceInvitations(profile.uid);
    if (cached?.data) {
      setMembers(cached.data.members);
      setPendingInvitations(cached.data.pendingInvitations);
      setLoading(false);
    } else {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- async access reload
      setLoading(true);
    }
    void reload().finally(() => setLoading(false));
  }, [profile?.uid]);

  useEffect(() => {
    if (!profile?.uid) return;
    return () => {
      setAccessUiSession(profile.uid, {
        clientsSectionOpen,
        colleaguesSectionOpen,
        expandedUserKeys,
      });
    };
  }, [
    profile?.uid,
    clientsSectionOpen,
    colleaguesSectionOpen,
    expandedUserKeys,
  ]);

  useEffect(() => {
    const fromQuery = searchParams.get("projectId") || "";
    if (!fromQuery) return;
    setForm((prev) =>
      prev.projectId === fromQuery ? prev : { ...prev, projectId: fromQuery },
    );
  }, [searchParams]);

  if (loading && !members.length && !pendingInvitations.length) {
    return <SiteSpinner />;
  }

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
    setShowClientTempPassword(false);
    setFormInstance((n) => n + 1);
  }

  function workspaceIdForProject(projectId: string) {
    const project = projects.find((p) => p.id === projectId);
    return project?.workspaceId || project?.companyId || "";
  }

  function projectsAvailableForUser(user: GroupedAccessUser) {
    const assigned = new Set(user.memberships.map((m) => m.projectId));
    return projects.filter((p) => !assigned.has(p.id));
  }

  function toggleUserExpanded(sectionKey: string, uid: string) {
    const key = `${sectionKey}|${uid}`;
    setExpandedUserKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function userExpanded(sectionKey: string, uid: string) {
    return expandedUserKeys[`${sectionKey}|${uid}`] === true;
  }

  function openAssignModal(user: GroupedAccessUser) {
    const available = projectsAvailableForUser(user);
    setAssignUser(user);
    setAssignProjectId(available[0]?.id || "");
    setAssignPreset("VIEW_ONLY");
    setError("");
    setSuccess("");
  }

  function closeAssignModal() {
    if (assignBusy) return;
    setAssignUser(null);
    setAssignProjectId("");
  }

  async function onShareSubmit(e: FormEvent) {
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
    setShareBusy(true);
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
      await reload({ force: true });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We could not share this project. Please try again.",
      );
    } finally {
      setShareBusy(false);
    }
  }

  async function onAssignSubmit(e: FormEvent) {
    e.preventDefault();
    if (!assignUser || !assignProjectId) {
      setError("Select a project to assign.");
      return;
    }
    const project = projects.find((p) => p.id === assignProjectId);
    const projectWorkspaceId = project?.workspaceId || project?.companyId || "";
    if (!projectWorkspaceId) {
      setError("Workspace is not ready yet. Refresh the page and try again.");
      return;
    }
    setAssignBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await shareProjectAccess({
        workspaceId: projectWorkspaceId,
        projectId: assignProjectId,
        inviteType: assignUser.isClient ? "CLIENT" : "COLLEAGUE",
        email: assignUser.email,
        displayName: assignUser.displayName || undefined,
        colleaguePreset: assignUser.isClient ? undefined : assignPreset,
      });
      const projectTitle = getProjectDisplayTitle(project) || "Project";
      setSuccess(
        result.alreadyShared
          ? `${assignUser.email} already has access to ${projectTitle}.`
          : `Assigned ${projectTitle} to ${assignUser.displayName || assignUser.email}.`,
      );
      closeAssignModal();
      await reload({ force: true });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We could not assign this project. Please try again.",
      );
    } finally {
      setAssignBusy(false);
    }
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
      await reload({ force: true });
    } catch (err) {
      alert(
        err instanceof Error ? err.message : "We could not revoke this invitation.",
      );
    } finally {
      setRowBusyId(null);
    }
  }

  async function onConfirmRemoveMember() {
    if (!removeMemberUser || removeMemberBusy) return;
    setRemoveMemberBusy(true);
    setError("");
    try {
      await removeAccessMember(removeMemberUser.uid);
      setRemoveMemberUser(null);
      setSuccess("Member removed successfully.");
      await reload({ force: true });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We could not remove this member. Please try again.",
      );
    } finally {
      setRemoveMemberBusy(false);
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
      await reload({ force: true });
    } catch (err) {
      alert(err instanceof Error ? err.message : "We could not revoke this access.");
    } finally {
      setRowBusyId(null);
    }
  }

  return (
    <div>
      <PageHeader
        kicker="ACCESS CONTROL"
        title="Project Access"
        description="Share projects with colleagues’ existing accounts, or create client logins with a temporary password they must change on first sign-in."
        action={
          projects.length ? (
            <Button variant="accent" onClick={() => setShareModalOpen(true)}>
              + Share Access
            </Button>
          ) : null
        }
      />

      {success && !shareModalOpen && !assignUser ? (
        <p
          style={{
            margin: "0 0 16px",
            fontSize: 14,
            color: "var(--sl-text-secondary)",
          }}
        >
          {success}
        </p>
      ) : null}

      {!projects.length ? (
        <section
          className="sl-accordion-item"
          style={{ padding: 16, maxWidth: 480 }}
        >
          <h2 style={{ margin: "0 0 8px", fontSize: 16, fontWeight: 650 }}>
            Create a project first
          </h2>
          <p
            style={{
              margin: "0 0 14px",
              fontSize: 14,
              color: "var(--sl-text-secondary)",
            }}
          >
            Sharing must be attached to a project.
          </p>
          <Button href="/projects/new" variant="accent">
            Create project
          </Button>
        </section>
      ) : (
        <div
          style={{
            display: "grid",
            gap: 12,
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
            alignItems: "start",
          }}
        >
          <AccessUserSection
            sectionKey="clients"
            label="Clients"
            users={clients}
            sectionOpen={clientsSectionOpen}
            onSectionToggle={() => setClientsSectionOpen((v) => !v)}
            showPasswordStatus
            rowBusyId={rowBusyId}
            userExpanded={userExpanded}
            onUserToggle={toggleUserExpanded}
            onAssign={(user) => openAssignModal(user)}
            onRevoke={onRevokeMember}
            onRemoveMember={(user) => {
              setError("");
              setRemoveMemberUser(user);
            }}
            removeMemberBusyId={
              removeMemberBusy && removeMemberUser ? removeMemberUser.uid : null
            }
          />
          <AccessUserSection
            sectionKey="colleagues"
            label="Colleagues"
            users={colleagues}
            sectionOpen={colleaguesSectionOpen}
            onSectionToggle={() => setColleaguesSectionOpen((v) => !v)}
            rowBusyId={rowBusyId}
            userExpanded={userExpanded}
            onUserToggle={toggleUserExpanded}
            onAssign={(user) => openAssignModal(user)}
            onRevoke={onRevokeMember}
            onRemoveMember={(user) => {
              setError("");
              setRemoveMemberUser(user);
            }}
            removeMemberBusyId={
              removeMemberBusy && removeMemberUser ? removeMemberUser.uid : null
            }
          />
        </div>
      )}

      {pendingInvitations.length ? (
        <section style={{ marginTop: 28 }}>
          <h2 style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 650 }}>
            Legacy pending invitations
          </h2>
          <p
            style={{
              margin: "0 0 12px",
              fontSize: 13,
              color: "var(--sl-text-secondary)",
            }}
          >
            Old invitation links no longer grant access. Revoke them to clean up.
          </p>
          <Accordion>
            {pendingInvitations.map((invite) => (
              <div
                key={invite.id}
                className="sl-accordion-item"
                style={{ marginBottom: 8 }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 12,
                    padding: "12px 14px",
                    flexWrap: "wrap",
                    alignItems: "center",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 650 }}>
                      {invite.displayName || invite.email}
                    </div>
                    <div
                      style={{
                        fontSize: 13,
                        color: "var(--sl-text-secondary)",
                      }}
                    >
                      {invite.email}
                      <br />
                      {invite.inviteType === "CLIENT" ? "Client" : "Colleague"}
                      {invite.colleaguePreset
                        ? ` · ${invite.colleaguePreset}`
                        : ""}{" "}
                      · {invite.projectTitle}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    disabled={rowBusyId === invite.id}
                    onClick={() => void onRevokeInvitation(invite)}
                  >
                    {rowBusyId === invite.id ? "Revoking…" : "Revoke"}
                  </Button>
                </div>
              </div>
            ))}
          </Accordion>
        </section>
      ) : null}

      <Modal
        open={shareModalOpen}
        title="Share access"
        onClose={() => {
          if (shareBusy) return;
          setShareModalOpen(false);
          setError("");
        }}
      >
        <form
          key={`${formKey}-${formInstance}`}
          autoComplete="off"
          onSubmit={onShareSubmit}
          style={{ display: "grid", gap: 12 }}
        >
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="site-choice"
              data-active={form.inviteType === "CLIENT"}
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  inviteType: "CLIENT",
                  temporaryPassword:
                    prev.inviteType === "COLLEAGUE"
                      ? DEFAULT_CLIENT_TEMPORARY_PASSWORD
                      : prev.temporaryPassword,
                }))
              }
              style={{ flex: 1 }}
            >
              <div>
                <strong>Client</strong>
                <span>New login with a temporary password.</span>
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
                <span>Existing SiteLedger account.</span>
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
            label={
              form.inviteType === "CLIENT" ? "Client email" : "Registered email"
            }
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
              <div className="sl-input-password-row">
                <div className="sl-input-password-wrap">
                  <SiteInput
                    type={showClientTempPassword ? "text" : "password"}
                    name="temporaryPassword"
                    autoComplete="new-password"
                    value={form.temporaryPassword}
                    onChange={(e) => set("temporaryPassword", e.target.value)}
                    required
                    minLength={6}
                  />
                  <IconButton
                    type="button"
                    className="sl-input-password-toggle"
                    title={
                      showClientTempPassword ? "Hide password" : "Show password"
                    }
                    aria-label={
                      showClientTempPassword ? "Hide password" : "Show password"
                    }
                    aria-pressed={showClientTempPassword}
                    onClick={() => setShowClientTempPassword((v) => !v)}
                  >
                    {showClientTempPassword ? (
                      <EyeOff size={18} />
                    ) : (
                      <Eye size={18} />
                    )}
                  </IconButton>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() =>
                    set("temporaryPassword", generateTemporaryPassword())
                  }
                >
                  Generate
                </Button>
              </div>
            </SiteField>
          ) : null}

          <SiteField label="Assign to project *">
            <Select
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
            </Select>
          </SiteField>

          {form.inviteType === "COLLEAGUE" ? (
            <SiteField label="Access level">
              <Select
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
              </Select>
            </SiteField>
          ) : null}

          {error && shareModalOpen ? (
            <p style={{ margin: 0, color: "var(--sl-danger, var(--site-danger))" }}>
              {error}
            </p>
          ) : null}
          {success && shareModalOpen ? (
            <p style={{ margin: 0, color: "var(--sl-text-secondary)" }}>
              {success}
            </p>
          ) : null}
          <div className="sl-modal-actions">
            <Button
              type="button"
              variant="ghost"
              disabled={shareBusy}
              onClick={() => setShareModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="accent" disabled={shareBusy}>
              {shareBusy ? "Sharing…" : "Share"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={assignUser !== null}
        title="Assign project"
        onClose={closeAssignModal}
      >
        {assignUser ? (
          <form onSubmit={onAssignSubmit} style={{ display: "grid", gap: 12 }}>
            <SiteField label="Name">
              <SiteInput
                readOnly
                value={assignUser.displayName || assignUser.email}
              />
            </SiteField>
            <SiteField label="Email">
              <SiteInput readOnly value={assignUser.email} />
            </SiteField>
            <SiteField label="Project">
              <Select
                value={assignProjectId}
                onChange={(e) => setAssignProjectId(e.target.value)}
                required
                disabled={!projectsAvailableForUser(assignUser).length}
              >
                {!projectsAvailableForUser(assignUser).length ? (
                  <option value="">No projects available</option>
                ) : (
                  projectsAvailableForUser(assignUser).map((p) => (
                    <option key={p.id} value={p.id}>
                      {getProjectDisplayTitle(p)}
                    </option>
                  ))
                )}
              </Select>
            </SiteField>
            {assignUser.isClient ? (
              <p
                style={{
                  margin: 0,
                  fontSize: 13,
                  color: "var(--sl-text-secondary)",
                }}
              >
                Client access uses the standard view-only journey and media
                permissions for this project.
              </p>
            ) : (
              <SiteField label="Access level">
                <Select
                  value={assignPreset}
                  onChange={(e) =>
                    setAssignPreset(e.target.value as ColleaguePreset)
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
                </Select>
              </SiteField>
            )}
            {error && assignUser ? (
              <p style={{ margin: 0, color: "var(--sl-danger, var(--site-danger))" }}>
                {error}
              </p>
            ) : null}
            <div className="sl-modal-actions">
              <Button
                type="button"
                variant="ghost"
                disabled={assignBusy}
                onClick={closeAssignModal}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="accent"
                disabled={
                  assignBusy || !projectsAvailableForUser(assignUser).length
                }
              >
                {assignBusy ? "Assigning…" : "Assign project"}
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(removeMemberUser)}
        title="Remove member?"
        danger
        busy={removeMemberBusy}
        cancelLabel="Cancel"
        confirmLabel={
          removeMemberBusy ? "Removing…" : "Remove member"
        }
        description={
          removeMemberUser ? (
            <>
              Are you sure you want to permanently remove this member?
              <br />
              <br />
              <strong>Name:</strong>{" "}
              {removeMemberUser.displayName || removeMemberUser.email}
              <br />
              <strong>Email:</strong> {removeMemberUser.email}
              <br />
              <strong>Assigned projects:</strong>{" "}
              {removeMemberUser.memberships.length}
              <br />
              <br />
              This will permanently delete the login account and remove access
              to all assigned projects.
              <br />
              <br />
              All project data and historical records will be preserved.
              <br />
              <br />
              This action cannot be undone.
            </>
          ) : null
        }
        onCancel={() => {
          if (removeMemberBusy) return;
          setRemoveMemberUser(null);
        }}
        onConfirm={() => void onConfirmRemoveMember()}
      />
    </div>
  );
}

function AccessUserSection({
  sectionKey,
  label,
  users,
  sectionOpen,
  onSectionToggle,
  showPasswordStatus = false,
  rowBusyId,
  userExpanded,
  onUserToggle,
  onAssign,
  onRevoke,
  onRemoveMember,
  removeMemberBusyId,
}: {
  sectionKey: string;
  label: string;
  users: GroupedAccessUser[];
  sectionOpen: boolean;
  onSectionToggle: () => void;
  showPasswordStatus?: boolean;
  rowBusyId: string | null;
  userExpanded: (sectionKey: string, uid: string) => boolean;
  onUserToggle: (sectionKey: string, uid: string) => void;
  onAssign: (user: GroupedAccessUser) => void;
  onRevoke: (member: WorkspaceMemberSummary) => Promise<void>;
  onRemoveMember: (user: GroupedAccessUser) => void;
  removeMemberBusyId: string | null;
}) {
  return (
    <Accordion className="sl-access-section">
      <AccordionItem
        open={sectionOpen}
        onToggle={onSectionToggle}
        title={
          <span>
            <Chevron open={sectionOpen} />
            {label} ({users.length})
          </span>
        }
      >
        {!users.length ? (
          <p
            style={{
              margin: 0,
              fontSize: 13,
              color: "var(--sl-text-secondary)",
            }}
          >
            No {label.toLowerCase()} shared yet.
          </p>
        ) : (
          <Accordion>
            {users.map((user) => {
              const open = userExpanded(sectionKey, user.uid);
              const projectCount = user.memberships.length;
              return (
                <AccordionItem
                  key={user.uid}
                  open={open}
                  onToggle={() => onUserToggle(sectionKey, user.uid)}
                  title={
                    <span>
                      <Chevron open={open} />
                      <span style={{ fontWeight: 700 }}>
                        {user.displayName || user.email}
                      </span>
                      <span
                        style={{
                          display: "block",
                          fontSize: 12,
                          fontWeight: 400,
                          color: "var(--sl-text-secondary)",
                          marginTop: 2,
                        }}
                      >
                        {user.email}
                      </span>
                    </span>
                  }
                  meta={
                    <span
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        flexShrink: 0,
                      }}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      <span
                        style={{
                          fontSize: 12,
                          color: "var(--sl-text-secondary)",
                          fontWeight: 500,
                        }}
                      >
                        {projectCount} project{projectCount === 1 ? "" : "s"}
                      </span>
                      <Button
                        type="button"
                        variant="soft"
                        className="sl-access-meta-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAssign(user);
                        }}
                      >
                        + Add Project
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className="sl-access-meta-btn sl-access-remove-member-btn"
                        disabled={removeMemberBusyId === user.uid}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveMember(user);
                        }}
                      >
                        {removeMemberBusyId === user.uid
                          ? "Removing…"
                          : "Remove member"}
                      </Button>
                    </span>
                  }
                >
                  <div style={{ display: "grid", gap: 6 }}>
                    {[...user.memberships]
                      .sort((a, b) =>
                        a.projectTitle.localeCompare(b.projectTitle),
                      )
                      .map((member) => {
                        const rowKey = member.uid + member.projectId;
                        return (
                          <div
                            key={rowKey}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              gap: 10,
                              padding: "8px 10px",
                              border: "1px solid var(--sl-border)",
                              borderRadius: "var(--sl-radius-button)",
                              background: "var(--sl-surface-muted, #fafaf9)",
                              flexWrap: "wrap",
                              alignItems: "center",
                            }}
                          >
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontSize: 14, fontWeight: 600 }}>
                                {member.projectTitle}
                              </div>
                              <div
                                style={{
                                  fontSize: 12,
                                  color: "var(--sl-text-secondary)",
                                  marginTop: 2,
                                }}
                              >
                                {permissionLabel(member.permissionPreset)}
                                {" · "}
                                {member.status === "ACTIVE"
                                  ? "Active"
                                  : member.status}
                                {showPasswordStatus ? (
                                  <>
                                    {" · "}
                                    Temp password:{" "}
                                    {member.mustChangePassword
                                      ? "Pending first login"
                                      : "Updated by client"}
                                  </>
                                ) : null}
                              </div>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={rowBusyId === rowKey}
                              style={{ fontSize: 13 }}
                              onClick={() => void onRevoke(member)}
                            >
                              {rowBusyId === rowKey
                                ? "Removing…"
                                : "Remove access"}
                            </Button>
                          </div>
                        );
                      })}
                  </div>
                </AccordionItem>
              );
            })}
          </Accordion>
        )}
      </AccordionItem>
    </Accordion>
  );
}