# Wiring (WIR-001–004)

| ID | From | To | Evidence |
|----|------|-----|----------|
| WIR-001 | `(staff)/access/page.tsx` | `POST /api/access/share` | form submit in page.tsx; `route.ts` calls `shareProjectAccess` |
| WIR-002 | `(staff)/media/page.tsx` | Firestore listeners + Bunny upload APIs | `use-media-page.ts` |
| WIR-003 | `auth-gate.tsx`, `middleware.ts` | `auth-context.tsx` | session guards |
| WIR-004 | `(staff)/projects/page.tsx` | `GET/POST /api/projects/list` | project listing |

Management wiring: `(staff)/management/page.tsx` → `/api/admin/users/*` with Bearer token.