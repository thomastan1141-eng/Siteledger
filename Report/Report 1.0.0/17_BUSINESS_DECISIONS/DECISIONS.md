# Business / technical decisions (DEC-001–014)

| ID | Decision | Evidence |
|----|----------|----------|
| DEC-001 | Project access requires creator OR ACTIVE member; not company admin | `firestore.rules` project `allow get` |
| DEC-002 | Company admin does not auto-access all projects | rules comments ~348 |
| DEC-003 | All features use current `projectId` + resolved workspace | `.cursor/rules` in snapshot `AGENTS.md` chain |
| DEC-004 | Clients are VIEWER with visibility gates | `permissions.ts`, rules |
| DEC-005 | Colleague presets expand to granular booleans | `permissions.ts` |
| DEC-006 | Disabled Auth + inactive profile block session | `auth.ts` |
| DEC-007 | Access clients get temporary password + mustChangePassword | `access/page.tsx`, `project-access.ts` |
| DEC-008 | Media delete uses server API for Storage + Firestore | `delete-media.ts` |
| DEC-009 | Video on Bunny, images in Storage | `bunny/media-store.ts` |
| DEC-010 | Management behind account-creator allowlist | `account-creator-auth.ts` |
| DEC-011 | Trashed projects purged by cron HTTP job | `cron/purge-trashed/route.ts` |
| DEC-012 | No Firebase Cloud Functions in repo | `firebase.json` |
| DEC-013 | Legacy schedule visible to clients if `clientVisible` absent | `firestore.rules` schedule read |
| DEC-014 | Purchase costs in `purchases/{id}/private` | `firestore.rules` nested match |