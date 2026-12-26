# Data model summary

Types: `src/lib/types.ts`. Services encapsulate Firestore paths per project. Ownership: tenant `companies/{workspaceId}`, global profile `users/{uid}`.

Purchases private costs: subcollection `purchases/{id}/private/{docId}` (DEC-014).

Synchronization: share batches update member + project arrays + global user index (`project-access.ts`).