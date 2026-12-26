# Authentication

- Client: Firebase Auth SDK (`firebase.ts`), context in `auth-context.tsx`.
- Server APIs: Bearer ID token via `verifyAuthenticatedRequest` / `verifyOnboardingRequest` / `verifyAccountCreatorRequest`.
- Profile document: `users/{uid}` with `active`, `deleted`, `mustChangePassword`, `accountSource`.
- **Defect D004**: missing profile does not block default API verification (`auth.ts` assertProfileAllowsSession).
- Rules: `accountIsActive()` reads `users/{uid}` (PER-001).

Evidence: `21_SOURCE_CODE/src/lib/server/auth.ts`, `firestore.rules` users match.