"use client";

import { FormEvent, useEffect, useState } from "react";
import {
  SiteButton,
  SiteField,
  SiteInput,
  SiteSelect,
  SiteSpinner,
} from "@/components/progress/primitives";
import { ACCOUNT_TITLES } from "@/lib/account-name";
import {
  createManagedAccountViaApi,
  fetchAllocatableProjects,
  type AllocatableProject,
  type ManagedAccountRole,
} from "@/lib/services/admin-users";
import { ProjectAllocationPicker } from "@/components/accounts/project-allocation-picker";
import { useAuth } from "@/lib/auth-context";
import {
  cachedAllocatableProjects,
  peekCachedAllocatableProjects,
} from "@/lib/cache/cached-data";

type Props = {
  onCreated: () => void;
};

export function CreateAccountTab({ onCreated }: Props) {
  const { profile } = useAuth();
  const [title, setTitle] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<ManagedAccountRole>("staff");
  const [projects, setProjects] = useState<AllocatableProject[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    if (!profile?.uid) return;
    let cancelled = false;
    const cached = peekCachedAllocatableProjects(profile.uid);
    if (cached?.data?.length) {
      setProjects(cached.data);
    } else {
      setLoadingProjects(true);
    }
    void cachedAllocatableProjects(profile.uid)
      .then((list) => {
        if (!cancelled) setProjects(list);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not load projects.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingProjects(false);
      });
    return () => {
      cancelled = true;
    };
  }, [profile?.uid]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setSuccess("");
    if (!name.trim()) {
      setError("Name is required.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    setBusy(true);
    try {
      const projectAllocations = projects
        .filter((p) => selected.has(`${p.workspaceId}/${p.projectId}`))
        .map((p) => ({
          workspaceId: p.workspaceId,
          projectId: p.projectId,
        }));
      const result = await createManagedAccountViaApi({
        title: title || null,
        name: name.trim(),
        email: email.trim(),
        password,
        role,
        projectAllocations,
      });
      setSuccess(`Account created for ${result.email}.`);
      setTitle("");
      setName("");
      setEmail("");
      setPassword("");
      setRole("staff");
      setSelected(new Set());
      onCreated();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We could not create this account.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} style={{ display: "grid", gap: 16, maxWidth: 560 }}>
      <SiteField label="Title">
        <SiteSelect value={title} onChange={(e) => setTitle(e.target.value)}>
          <option value="">—</option>
          {ACCOUNT_TITLES.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </SiteSelect>
      </SiteField>

      <SiteField label="Name">
        <SiteInput
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          autoComplete="name"
        />
      </SiteField>

      <SiteField label="Email address">
        <SiteInput
          type="email"
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </SiteField>

      <SiteField label="Password">
        <div style={{ display: "flex", gap: 8 }}>
          <SiteInput
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
            style={{ flex: 1 }}
          />
          <SiteButton
            type="button"
            variant="ghost"
            onClick={() => setShowPassword((v) => !v)}
          >
            {showPassword ? "Hide" : "Show"}
          </SiteButton>
        </div>
      </SiteField>

      <SiteField label="Role">
        <SiteSelect
          value={role}
          onChange={(e) => setRole(e.target.value as ManagedAccountRole)}
        >
          <option value="admin">admin</option>
          <option value="staff">staff</option>
          <option value="client">client</option>
        </SiteSelect>
      </SiteField>

      <SiteField label="Allocate Project">
        {loadingProjects ? (
          <SiteSpinner label="Loading projects…" />
        ) : projects.length === 0 ? (
          <p style={{ margin: 0, fontSize: 14, color: "var(--site-text-secondary)" }}>
            No projects available to allocate.
          </p>
        ) : (
          <ProjectAllocationPicker
            projects={projects}
            selected={selected}
            onChange={setSelected}
          />
        )}
      </SiteField>

      {error ? (
        <p style={{ color: "var(--site-danger)", fontSize: 14, margin: 0 }}>
          {error}
        </p>
      ) : null}
      {success ? (
        <p
          style={{
            color: "var(--site-text-secondary)",
            fontSize: 14,
            margin: 0,
          }}
        >
          {success}
        </p>
      ) : null}

      <SiteButton type="submit" variant="accent" disabled={busy}>
        {busy ? "Creating…" : "Create Account"}
      </SiteButton>
    </form>
  );
}
