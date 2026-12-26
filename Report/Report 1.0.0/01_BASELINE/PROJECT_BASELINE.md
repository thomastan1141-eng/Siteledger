# Project baseline — Report 1.0.0

## Authorized root (verified)

| Item | Value |
|------|--------|
| Absolute path | `C:\Users\User\Desktop\New System\Siteledger_latest` |
| `package.json` name / version | `projecttrack` / `0.1.0` |
| Git HEAD | `1e77a6803ff679b61b977c9a54a505a370144317` |
| Remote | `origin` → `https://github.com/thomastan1141-eng/Siteledger` |
| Branch | `master` (tracking `origin/master`) |

Evidence: `22_VERIFICATION/GIT_BEFORE_AFTER.txt`, `21_SOURCE_CODE/package.json`.

## Non-authoritative copy (do not audit)

A separate working tree exists at `C:\Users\User\OneDrive\Desktop\Siteledger_latest`. This audit **did not** use it as the source of truth. Cursor workspace may still point at OneDrive; all artifacts in this report were collected from **New System** only.

## Application working tree at audit start

- **Committed application source**: unchanged at HEAD (no staged application edits).
- **New untracked content**: `Report/` tree from this audit only (see `UNTRACKED_FILES.txt`).
- **Excluded from snapshot**: `node_modules`, `.next`, `.git`, `.env.local`, prior reports.

## Package / runtime stack (from source)

- Next.js `16.2.12`, React `19.2.4`, Firebase client `12.17.0`, firebase-admin `13.10.0`
- Deployment config: Firebase App Hosting (`apphosting.yaml`), Firestore + Storage rules in repo
- **No** Cloud Functions package in `firebase.json` — server logic is Next.js App Router API routes + Admin SDK

Evidence: `21_SOURCE_CODE/package.json`, `21_SOURCE_CODE/firebase.json`.

## Production deployment verification

| Check | Status |
|-------|--------|
| App Hosting rollout SHA vs git HEAD | **NOT_VERIFIED** (no production API called during audit) |
| Live Firestore rules vs repo | **NOT_VERIFIED** |
| Firebase Auth console settings (self-signup off) | **NOT_VERIFIED** |
| CRON / purge schedule in production | **NOT_VERIFIED** |

See `22_VERIFICATION/UNVERIFIED_ITEMS.md`.

## Inventory snapshot

See `INVENTORY_COUNTS.md` (162 `src` files, 35 API routes, 30 pages, 33 test files).