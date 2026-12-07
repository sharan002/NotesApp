# Security Specification & Payload-First TDD

## 1. Data Invariants

1. **PII Isolation**: `/users/{userId}` contains `email` and profile info. Only the authenticated, email-verified user whose `request.auth.uid == userId` may `get`, `create`, `update`, or `delete` their profile. Blanket `list` on `/users` is forbidden.
2. **Master Gate Ownership**: Every page under `/users/{userId}/pages/{pageId}` belongs exclusively to `{userId}`, and `ownerId` inside the document must match both `{userId}` and `request.auth.uid`.
3. **Path Variable Hardening**: Both `userId` and `pageId` must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars) for single-document reads/writes.
4. **Strict Schema & Shadow Field Prevention**: Every `create` and `update` must pass `isValidUserProfile()` or `isValidPage()`, enforcing exact `keys().hasAll(...)` and `keys().hasOnly(...)` allowlists, type checks, and `.size()` caps.
5. **Immutability & Temporal Integrity**: `uid`, `id`, `ownerId`, and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
6. **Bounded Blocks Array**: `blocks` is capped at 250 items and validated at index 0 for strict block schema integrity.
7. **Action-Based Updates**: Updates are partitioned into explicit actions with `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Attack Payloads

1. **Cross-User Profile Read**: User B attempts `get(/users/userA)`. Expected: `PERMISSION_DENIED`.
2. **Profile List Scraping**: User A attempts `list(/users)`. Expected: `PERMISSION_DENIED`.
3. **Shadow Field Injection on Profile**: User A creates `/users/userA` with extra field `isAdmin: true`. Expected: `PERMISSION_DENIED`.
4. **UID Spoofing on Page Create**: User A creates `/users/userA/pages/p1` with `ownerId: "userB"`. Expected: `PERMISSION_DENIED`.
5. **Cross-User Page Write**: User B creates `/users/userA/pages/p1` with `ownerId: "userB"`. Expected: `PERMISSION_DENIED`.
6. **ID Poisoning**: User A creates `/users/userA/pages/bad$id..with!chars`. Expected: `PERMISSION_DENIED`.
7. **Unverified Email Write**: User A with `email_verified: false` attempts to create a page. Expected: `PERMISSION_DENIED`.
8. **Immutable Owner Tampering**: User A updates `/users/userA/pages/p1` to change `ownerId` or `createdAt`. Expected: `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: User A creates a page with a backdated `createdAt` timestamp != `request.time`. Expected: `PERMISSION_DENIED`.
10. **Oversized Title / Denial of Wallet**: User A writes a 5,000-character `title` (> 300 max). Expected: `PERMISSION_DENIED`.
11. **Malformed Block Element Poisoning**: User A writes `blocks: [{ hacked: true }]` missing required block keys. Expected: `PERMISSION_DENIED`.
12. **Cross-User Page List Query**: User B queries `collection('/users/userA/pages')`. Expected: `PERMISSION_DENIED`.
