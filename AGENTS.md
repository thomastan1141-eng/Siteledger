<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

<!-- BEGIN:firebase-change-policy -->
# Firebase change policy (mandatory)

You are **STRICTLY PROHIBITED** from independently:

- Modifying the Firebase database structure.
- Creating new collections or subcollections.
- Adding, removing, or renaming database fields.
- Modifying Firestore Rules or Storage Rules.
- Modifying Firestore indexes.
- Changing existing Firebase read/write architecture.
- Changing Firebase Authentication architecture.
- Creating alternative or parallel database structures.
- Executing database migrations or backfills.

All UI modifications must reuse the existing Firebase architecture.

If any requested functionality requires Firebase changes, **STOP** before making those changes and report:

- Why the change is necessary.
- Exactly what needs to change.
- Which existing data and functionality will be affected.
- Whether an alternative using the existing structure is possible.

Wait for the user's **explicit approval** before proceeding.

Performance optimization does **not** constitute authorization to modify Firebase.

This restriction applies to all current and future tasks.
<!-- END:firebase-change-policy -->