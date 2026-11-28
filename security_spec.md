# FocusAI Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Data Invariants

1. **Strict Ownership Isolation**: Every document in `/users/{userId}`, `/tasks/{taskId}`, and `/reminders/{reminderId}` belongs exclusively to the authenticated, email-verified user whose `request.auth.uid` matches the document owner (`userId`). No cross-user read, list, create, update, or delete is allowed.
2. **PII Isolation**: `/users/{userId}` contains `email`. Blanket `list` is completely denied (`allow list: if false;`), and `get` is restricted solely to `request.auth.uid == userId`.
3. **Referential Integrity on Linked Tasks**: If a reminder specifies a non-empty `taskId`, that task document MUST exist in `/tasks/{taskId}` and MUST have `userId == request.auth.uid`. A user cannot link a reminder to a non-existent task or another user's task.
4. **Immutable Core Fields**: `userId`, `reminderId`/`taskId`, and `createdAt` can never be altered after document creation.
5. **Server Timestamp Enforcement**: `createdAt` must equal `request.time` on create; `updatedAt` must equal `request.time` on both create and update.
6. **Terminal State Locking**: Once a reminder or task reaches `status == 'completed'`, subsequent updates are rejected (completed records are immutable history; users may delete them or create a new occurrence).
7. **Strict Key & Volumetric Validation**: Shadow fields are rejected via `hasAll` + `hasOnly` on create and action-scoped `affectedKeys().hasOnly(...)` on update. Every string enforces explicit `.size()` limits and regex patterns (`YYYY-MM-DD`, `HH:mm`, `^[a-zA-Z0-9_\-]+$`).
8. **Secure List Queries**: `allow list` on `/tasks` and `/reminders` explicitly enforces `resource.data.userId == request.auth.uid` with zero `get()`/`exists()` calls.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return `PERMISSION_DENIED`)

1. **Cross-User Read (`users`)**: User B attempts `get('/users/userA')` to scrape User A's email PII.
2. **Collection Scrape (`users`)**: User A attempts `list('/users')` to enumerate all users.
3. **Unfiltered List (`reminders`)**: User A queries `/reminders` without `where('userId', '==', userA.uid)`.
4. **Identity Spoofing (`reminders` create)**: User A creates a reminder with `userId: 'userB'`.
5. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to create a reminder.
6. **Shadow / Ghost Field Injection**: User A creates or updates a reminder with an extra field `{ isAdmin: true }`.
7. **ID Poisoning**: User A attempts to create `/reminders/invalid$id!with..badchars` or a 200-char ID.
8. **Cross-User Task Linking**: User A creates a reminder with `taskId: 'task_owned_by_userB'`.
9. **Orphan Task Linking**: User A creates a reminder with `taskId: 'non_existent_task_999'`.
10. **Client Timestamp Forgery**: User A creates a reminder with a forged client timestamp instead of `serverTimestamp()` (`request.time`).
11. **Terminal State Tampering**: User A attempts to update a reminder whose `existing().status == 'completed'` back to `'scheduled'`.
12. **Value / Size Poisoning on Update**: User A updates `title` on a scheduled reminder with a 500-character string (exceeding `maxLength: 140`) or invalid `time: '99:99'`.
