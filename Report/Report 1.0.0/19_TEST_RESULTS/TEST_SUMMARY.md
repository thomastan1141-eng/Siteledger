# Test results — Report 1.0.0

Executed at authorized root on audit date (local). Logs retained verbatim.

| TST ID | Command | Result | Evidence |
|--------|---------|--------|----------|
| TST-001 | `npm run typecheck` | **PASS** (exit 0, no diagnostics) | `typecheck.log` |
| TST-002 | `npm run test:unit` | **PASS** — 28 files, 157 tests | `test-unit.log` |
| TST-003 | `npm run test:rules` | **PASS** — 5 files, 67 tests (Firestore + Storage emulators) | `test-rules.log` |
| TST-004 | `npm run build` | **NOT_RUN** (out of scope for baseline audit time budget) | — |
| TST-005 | `npm run lint` | **NOT_RUN** | — |
| TST-006 | Production smoke / E2E | **NOT_RUN** | — |

Emulator note: Firestore emulator received SIGKILL on shutdown after successful tests (`test-rules.log`); tests completed with exit code 0.