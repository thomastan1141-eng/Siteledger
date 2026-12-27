import type { Project } from "@/lib/types";
import { getProjectManagerName } from "@/lib/utils";

/** Server-side search parity with client matchesProjectSearch. */
export function matchesProjectSearchFields(
  project: Pick<
    Project,
  "name" | "code" | "address" | "clientName" | "manager" | "managerName"
  >,
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [
    project.name,
    project.code,
    project.address,
    project.clientName,
    project.manager,
    project.managerName,
    getProjectManagerName(project),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
}