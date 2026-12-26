"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AllocatableProject } from "@/lib/services/admin-users";

const MAX_INLINE_LABELS = 2;

function projectKey(project: AllocatableProject) {
  return `${project.workspaceId}/${project.projectId}`;
}

type Props = {
  projects: AllocatableProject[];
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
};

export function ProjectAllocationPicker({
  projects,
  selected,
  onChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const selectedProjects = useMemo(
    () => projects.filter((p) => selected.has(projectKey(p))),
    [projects, selected],
  );

  const triggerLabel = useMemo(() => {
    if (selectedProjects.length === 0) return "Select projects";
    if (selectedProjects.length > MAX_INLINE_LABELS) {
      return `已选 ${selectedProjects.length} 个项目`;
    }
    return selectedProjects
      .map((p) => p.address || "Untitled project")
      .join("、");
  }, [selectedProjects]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  function toggleProject(key: string) {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(next);
  }

  return (
    <div ref={rootRef} style={{ position: "relative" }}>
      <button
        type="button"
        className="site-select"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        style={{
          width: "100%",
          textAlign: "left",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <span
          style={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            color:
              selectedProjects.length === 0
                ? "var(--site-text-secondary)"
                : "var(--site-text)",
          }}
        >
          {triggerLabel}
        </span>
        <span aria-hidden style={{ fontSize: 12, opacity: 0.7 }}>
          {open ? "▲" : "▼"}
        </span>
      </button>

      {open ? (
        <div
          role="listbox"
          aria-multiselectable
          style={{
            position: "absolute",
            zIndex: 20,
            top: "calc(100% + 4px)",
            left: 0,
            right: 0,
            maxHeight: 220,
            overflow: "auto",
            border: "1px solid var(--site-border)",
            borderRadius: 8,
            background: "var(--site-surface, #fff)",
            boxShadow: "0 8px 24px rgba(0,0,0,0.08)",
            padding: 8,
          }}
        >
          {projects.map((project) => {
            const key = projectKey(project);
            const checked = selected.has(key);
            return (
              <button
                key={key}
                type="button"
                role="option"
                aria-selected={checked}
                onClick={() => toggleProject(key)}
                style={{
                  width: "100%",
                  display: "flex",
                  gap: 10,
                  alignItems: "flex-start",
                  textAlign: "left",
                  fontSize: 14,
                  padding: "8px 10px",
                  border: "none",
                  borderRadius: 6,
                  background: checked
                    ? "var(--site-surface-muted, rgba(0,0,0,0.04))"
                    : "transparent",
                  color: "var(--site-text)",
                  cursor: "pointer",
                }}
              >
                <span
                  aria-hidden
                  style={{
                    width: 16,
                    height: 16,
                    marginTop: 2,
                    borderRadius: 3,
                    border: checked
                      ? "1px solid var(--site-text)"
                      : "1px solid var(--site-border)",
                    background: checked ? "var(--site-text)" : "transparent",
                    flexShrink: 0,
                  }}
                />
                <span>{project.address || "Untitled project"}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
