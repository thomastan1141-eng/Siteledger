# SiteLedger System Report

> Generated from the current codebase only. No architecture proposals.  
> Marks: **NOT FOUND** = absent in code; **NEEDS VERIFICATION** = cannot confirm from code alone.

---

## 1. System Overview

### Purpose

SiteLedger is a construction / renovation **project progress** product for studios. Owners create projects, manage stages and calendars, post journal updates with photos/videos, track purchases, and share controlled access with clients and colleagues.

### Main capabilities

| Area | Status |
|------|--------|
| Auth (signup / login / email verify / onboarding) | Present |
| Workspace (studio) ownership | Present |
| Projects (create, overview, settings, trash) | Present |
| Stages / 12-week timeline / month calendar | Present |
| Journal / Journey (daily updates + media) | Present |
| Media library (photos + Bunny videos, pagination) | Present |
| Purchases (categories, photos, private cost) | Present |
| Project Access (share CLIENT / COLLEAGUE) | Present |
| 3D / cover overview images | Present |
| Independent Tasks | **NOT FOUND** |
| Document / PDF library | **NOT FOUND** (rules path only) |
| SKP / SketchUp | **NOT FOUND** |
| Supplier / contractor roles | **NOT FOUND** |

### User journey (login → project)

1. `/login` → Firebase Auth email/password (`auth-context.tsx`).
2. `AuthGate` checks: signed in → email verified → onboarding complete → (optional) password change. **Does not** branch on `users.role`.
3. Land on `/dashboard`.
4. Create project: `/projects/new` → `POST /api/projects/create` → optional stages → `/projects/{id}`.
5. Or open an existing project from list (`GET /api/projects/list` = creator ∪ ACTIVE member).
6. Project chrome tabs: Overview, Journal/Journey, Media, Purchases, Settings (Settings hidden for CLIENT).
7. Share access: `/access` → `POST /api/access/share` (creator only; target must already be a verified Auth user).

---

## 2. System Architecture

```text
Browser (Next.js App Router, React 19)
    ├── Firebase Auth / Firestore / Storage (client SDK)
    └── Next.js API routes (firebase-admin + Bunny HTTP)

Firebase App Hosting (apphosting.yaml) → siteledger-52e17
Firestore + Storage Rules
Bunny Stream (videos only; TUS upload, embed playback, webhook)
```

| Layer | Implementation |
|-------|----------------|
| Frontend | Next.js **16.2.12**, React **19.2.4**, Tailwind 4, Zustand, date-fns, lucide-react |
| Backend | Next.js Route Handlers under `src/app/api/*` + `firebase-admin` |
| Firebase | Auth, Firestore, Storage |
| Hosting | **Firebase App Hosting** (`apphosting.yaml`). Traditional Firebase Hosting config: **NOT FOUND** in `firebase.json` |
| Cloud Functions | **NOT FOUND** (no `functions/`, none in `firebase.json`) |
| Video CDN | Bunny Stream (`tus-js-client`, server secrets in App Hosting) |
| Image processing | `sharp` (thumbnails / scripts) |

Data rule of thumb: **project data is always scoped by `projectId` + resolved `workspaceId`** under `companies/{workspaceId}/projects/{projectId}/...`. Do not guess workspace from the caller’s `defaultWorkspaceId` for shared projects.

---

## 3. Account & Permission (detail)

### Account architecture (current)

```text
Firebase Auth user
  → users/{uid}                    (SaaS profile; role field is LEGACY)
  → workspaces/{workspaceId}       (studio; ownerUid)
  → workspaces/{ws}/members/{uid}  (OWNER on signup)
  → companies/{ws}/users/{uid}     (mirror; legacy role "admin" on owner)

Project access (separate from workspace admin):
  → companies/{ws}/projects/{id}/members/{uid}   AUTHORITATIVE
  → project.staffIds[] / clientUserIds[]         denormalized indexes
```

**There is no cross-tenant global admin god-mode.**  
`users.role = "admin"` is written at onboarding for the studio owner as a **legacy label**. Project power is **`project.createdBy === uid`** (owner) or an **ACTIVE project member** doc. Workspace/company “admin” must not grant project rights (enforced in rules + server comments).

### Register

1. `/signup` → `createUserWithEmailAndPassword` + email verification. **No** Firestore profile yet.
2. `/verify-email` → after verified → `POST /api/onboarding`.
3. Onboarding creates workspace + OWNER membership + `users/{uid}` (`onboardingComplete: true`).

### Login

- `/login` → Auth persistence (trusted device vs session).
- Profile load from `users/{uid}`; `active === false` → sign out.
- Session inactivity / cross-tab logout via `session-guard.tsx`.

### User types in product terms

| Concept | In code | Notes |
|---------|---------|-------|
| Studio owner (normal creator) | Workspace OWNER + project `createdBy` | Primary power user |
| Colleague | `memberType: COLLEAGUE` | Shared staff on a project |
| Client / customer | `memberType: CLIENT` | Same app UI; Journey tab; visibility filters |
| Legacy `users.role` staff/client/admin | Field exists | **Must not** drive routing or authz |
| Supplier / contractor | **NOT FOUND** | — |
| Separate customer portal | Legacy `/client/*` **redirects to `/dashboard`** | Unified app |

### Project access control

| Mechanism | Detail |
|-----------|--------|
| Share | `POST /api/access/share` — **creator only**; target Auth user must exist + email verified |
| Unshare | `POST /api/access/unshare` |
| Invite-link create/accept | APIs return **410 disabled** |
| Access create (mint accounts) | **410 disabled** |
| Colleague presets | `VIEW_ONLY` \| `UPDATE_PROGRESS` \| `EDITOR` (+ historical `CUSTOM`) |
| Client preset | `effectivePermissions = null`; gated by `memberType` + `clientVisible` / journal `visibility` |
| EDITOR | Near-owner capabilities; **cannot** `manageProjectAccess` |
| Client writes | Media/journal/schedule/purchases mutations blocked (rules + UI) |

### Firestore Rules (pattern summary)

- Project read/write: creator **or** ACTIVE member (with colleague permission map / client visibility).
- `members` / `invitations`: client **write: false** (Admin SDK only).
- Clients cannot mutate `staffIds` / `clientUserIds` from the client SDK.
- Journal: clients only `visibility == client_visible`.
- Media: clients only client-visible / handover.
- Purchases: clients can read public purchase docs; **private/cost** only creator or `editPurchases`.
- Storage rules mirror the same creator / colleague / client model.

---

## 4. Project Structure

### Modules and how they connect

```text
Project (companies/{ws}/projects/{id})
├── Overview: cover, 3D images, stage summary, week timeline, month calendar, latest media
├── schedule/     → Stages (ScheduleItem)
├── dailyPlans/   → Month calendar day cards (work items, optional linkedStageId)
├── updates/      → Journal / Journey entries
├── media/        → Photos + Bunny videos (paginated in staff Media/Journal)
├── purchases/    → Purchase items (+ private/cost subdoc)
└── members/      → CLIENT / COLLEAGUE / OWNER membership
```

| Module | Create / edit | Linked by |
|--------|---------------|-----------|
| Project | `/api/projects/create` | `workspaceId`, `createdBy` |
| Stages | `schedule.ts` / Manage Stages UI | `projectId` |
| Calendar | `daily-plans.ts` | `projectId`; optional `linkedStageId` |
| Journal | `updates.ts` + JournalComposer | `date`; media may carry `updateId` / `date` |
| Media | `media.ts` + Bunny APIs + pagination | `projectId`, visibility, lifecycle |
| Purchases | `purchases.ts` | `projectId`; photos in Storage |
| Access | `/api/access/*` | member docs + arrays |
| Tasks | **NOT FOUND** | — |
| Documents | **NOT FOUND** | — |

UI shell: `(staff)` routes + `ProjectChrome`. CLIENT uses the same project page; Journal label becomes **Journey**; Settings tab hidden.

---

## 5. Firestore Structure

### Top-level

| Path | Important fields | Readers / writers |
|------|------------------|-------------------|
| `users/{uid}` | email, displayName, `role` (legacy), defaultWorkspaceId, onboardingComplete, projectIds, sharedWorkspaceIds, active | Self read; sensitive fields server-only write |
| `workspaces/{ws}` | ownerUid, plan, studioName | Owner / members |
| `workspaces/{ws}/members/{uid}` | role OWNER\|…, status | Onboarding / workspace admin paths |

### Tenant project tree (`companies/{workspaceId}/…`)

| Path | Important fields | Module |
|------|------------------|--------|
| `projects/{projectId}` | createdBy, clientName, address, dates, status, staffIds, clientUserIds, cover/3d, purchaseSettings, counts | All project modules |
| `projects/{id}/members/{uid}` | memberType, accessLevel, permissionPreset, permissions?, status | Access |
| `projects/{id}/invitations/{id}` | invite records (APIs largely disabled) | Access legacy |
| `projects/{id}/schedule/{id}` | name, dates, status, clientVisible, sortOrder | Stages |
| `projects/{id}/dailyPlans/{id}` | date, work items | Calendar |
| `projects/{id}/updates/{id}` | date, note, workItems, visibility, mediaIds | Journal |
| `projects/{id}/media/{id}` | type, storagePath/thumbnailPath or Bunny ids, visibility, clientVisible, mediaLifecycle | Media |
| `projects/{id}/purchases/{id}` | category, status, responsibility, public fields | Purchases |
| `…/purchases/{id}/private/cost` | private cost | Purchases (restricted) |
| `workCategories` | tenant categories | Categories |
| `reminders`, `createRequests`, `auditEvents` | ops / audit | Server / limited UI |
| `meta/setup` | legacy bootstrap | Onboarding edge case |

**Relationships:** Project is the hub. Stages and daily plans are schedule/calendar. Updates are narrative days. Media is ordered by `createdAt` for pagination and grouped by `date` in Journal. Members bind Auth users to a project without changing global `users.role`.

---

## 6. Firebase Storage

| Asset | Upload | Path pattern | View | Delete | Permission |
|-------|--------|--------------|------|--------|------------|
| Photos | Client SDK → Storage + Firestore media | `…/updates/{date}/{photos\|internal\|handover}/…` (+ `*_thumb.jpg`) | `getBlob` via `SecureStorageImage` (thumb in grid, original on click) | `DELETE /api/media/[mediaId]` | Creator / colleague perms / client read if visible |
| Videos | **Bunny only** (not Storage bytes) | Firestore metadata only | Embed token via `/api/bunny/videos/.../playback` | API + Bunny delete / soft lifecycle | Same membership model |
| Cover | Project settings | `…/projects/{id}/cover/…` | URL / Storage | With project update | editProjectDetails / owner |
| 3D overview images | Overview panel | `…/projects/{id}/3d/…` | Image URLs | With project update | Same as cover |
| Purchase photos | Purchases panel | `…/purchases/{id}/photos/…` | getBlob + token fallback for CLIENT | With purchase flows | Client read; write staff/owner |
| PDF | Rules allow `application/pdf` | `documents` kind in path helper | — | — | **App upload/view flow: NOT FOUND** |
| SKP / generic docs | — | — | — | — | **NOT FOUND** |

Storage rules align with Firestore membership + `clientVisible` metadata. Max object size in rules: 500MB (product video cap for Bunny is separate, 5GB in Bunny constants).

---

## 7. Customer / External Access

### Customer (CLIENT)

| Question | Answer |
|----------|--------|
| Can customer login? | **Yes** — same Auth + unified app |
| How is account created? | Customer self-registers (`/signup` → verify → onboarding). Access UI **cannot** mint accounts (create API disabled) |
| How bound to project? | Owner shares verified email via `/api/access/share` → CLIENT member doc + `clientUserIds` |
| Can see | Shared projects; client-visible schedule/plans; `client_visible` journal; client-visible/handover media; purchases (public fields); cover/3D |
| Cannot see / do | Settings; internal media/journal; private purchase cost; upload/edit/delete progress content; manage access |

Legacy `/client/*` layout always `replace("/dashboard")`.

### Supplier / contractor

**NOT FOUND** as types, roles, or modules. Closest model: share as **COLLEAGUE** with a permission preset.

---

## 8. Backend Logic

### Cloud Functions

**NOT FOUND.**

### Important API groups (`src/app/api`)

| Group | Examples |
|-------|----------|
| Account | `onboarding`, `organization/migrate` (stub/limited), `access/clear-password-flag` |
| Projects | `create`, `list`, `resolve`, `trash`, `restore`, `purge` |
| Access | `share`, `unshare`, `revoke` (delegates), `create` (disabled) |
| Invitations | `list`, `revoke`; `create`/`accept` disabled |
| Media | `DELETE/PATCH visibility`, Bunny download metadata |
| Bunny | create-upload, upload-complete, cancel, sync, playback, PATCH/DELETE, **webhook** |
| Cron | `cron/purge-trashed` (`CRON_SECRET`; expects external scheduler) |

### Automatic / async

- Bunny **webhook** (HMAC) updates video status.
- Client/server **sync** endpoints for processing videos.
- **Cron route** for purging trashed projects — scheduler wiring: **NEEDS VERIFICATION** in production ops.
- **No** Firestore `onSnapshot` usage found; UI reloads after mutations.

---

## 9. Security & Performance (observed)

| Issue | Severity | Notes |
|-------|----------|-------|
| Legacy `users.role` still written/stored | Low–med | Easy to misuse; code tries to ignore it for authz |
| Company `meta` readable by any signed-in user (rules) | Med | Over-broad tenant meta read |
| Client may receive project doc fields then stripped in app (e.g. internalNotes) | Med | Prefer rules-level field denial |
| Storage rules allow PDF/video types unused by app | Low | Policy/product mismatch |
| Jump pagination may read many cursor docs | Med | By design for skip; cost on large libraries |
| Legacy `ClientProjectProvider` still full-`listMedia` | Med | Dead portal path but code remains |
| Purchases often full-collection reads | Med | Scales poorly with item count |
| Disabled invite/create APIs still present | Low | Surface area / confusion |
| Duplicated tenant path concepts (`companyId` ≈ `workspaceId`) | Low | Ongoing compatibility debt |
| Thumbnail blob URL session cache | — | Mitigates remount re-download; memory tradeoff |

Realtime listener overload: **NOT FOUND** (no `onSnapshot` flood).

---

## 10. Final Summary

| Topic | Current state |
|-------|----------------|
| **Architecture** | Next.js 16 on Firebase App Hosting; Firestore + Storage + Auth; Bunny for video; Admin logic in API routes; **no Cloud Functions** |
| **Account** | Self-serve signup → verified onboarding → personal workspace OWNER; project sharing is separate |
| **Permission** | Project-centric: creator + ACTIVE members; COLLEAGUE presets; CLIENT visibility filters; workspace admin ≠ project admin |
| **Firestore** | SaaS `users`/`workspaces` + tenant `companies/{ws}/projects/{id}/…` subcollections |
| **Project** | Overview + stages + calendar + journal + media + purchases + access; no tasks/docs/SKP |
| **Media/docs** | Photos in Storage (+ thumbs); videos on Bunny; PDF/documents/SKP app flows **NOT FOUND** |
| **Customer/supplier** | CLIENT yes (unified app); supplier/contractor **NOT FOUND** |
| **Top risks** | (1) legacy role confusion, (2) rules vs app-layer field stripping for clients, (3) full-list reads on some remaining paths, (4) pagination skip cost on huge media sets, (5) cron purge ops not verifiable from repo alone |

---

*Sources: `src/lib/paths.ts`, `types.ts`, `permissions.ts`, `auth-context.tsx`, `auth-gate.tsx`, `firestore.rules`, `storage.rules`, `apphosting.yaml`, `firebase.json`, `src/app/api/**`, project/media/purchases/access services, `(client)/layout.tsx`.*
