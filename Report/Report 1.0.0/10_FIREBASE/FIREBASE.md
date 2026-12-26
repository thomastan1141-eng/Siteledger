# Firebase integration

| FB ID | Component | Verification |
|-------|-----------|--------------|
| FB-001 | Firestore rules + indexes | LOCAL_CONFIGURATION; EMULATOR_VERIFIED via test:rules |
| FB-002 | Storage rules | LOCAL_CONFIGURATION; EMULATOR_VERIFIED |
| FB-003 | App Hosting | LOCAL_CONFIGURATION (`apphosting.yaml`) |
| FB-004 | Client SDK | SOURCE_CODE_IMPLEMENTATION |

**Cloud Functions**: not configured. Admin SDK from Next server routes only.

Emulator ports: Firestore 8080, Storage 9199 (`firebase.json`).