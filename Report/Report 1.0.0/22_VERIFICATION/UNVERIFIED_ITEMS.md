# Unverified items — Report 1.0.0

| ID | Area | Verification level | Reason |
|----|------|-------------------|--------|
| UV-001 | Firebase App Hosting live revision | NOT_VERIFIED | No `firebase apphosting` read executed in this audit batch |
| UV-002 | Deployed Firestore rules | NOT_VERIFIED | Compared only to LOCAL_CONFIGURATION |
| UV-003 | Deployed Storage rules | NOT_VERIFIED | Emulator tests ≠ production |
| UV-004 | Deployed composite indexes | NOT_VERIFIED | Console index state not queried |
| UV-005 | Auth: email/password self-registration disabled | NOT_VERIFIED | Console setting |
| UV-006 | CRON scheduler + `CRON_SECRET` in prod | NOT_VERIFIED | Secret not in committed yaml |
| UV-007 | Bunny webhook URL + signing secret in prod | NOT_VERIFIED | |
| UV-008 | Cross-tenant meta read (D001) exploit in prod | NOT_VERIFIED | Confirmed in rules source only |
| UV-009 | `npm run build` success on clean CI | NOT_VERIFIED | Build not executed |
| UV-010 | OneDrive duplicate tree parity | NOT_VERIFIED | Only New System HEAD recorded |

Classification key: **LOCAL_CONFIGURATION** | **SOURCE_CODE_IMPLEMENTATION** | **EMULATOR_VERIFIED** | **PRODUCTION_VERIFIED** | **NOT_VERIFIED**