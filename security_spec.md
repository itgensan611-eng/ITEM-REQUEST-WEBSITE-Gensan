# Firestore Security Specification

## 1. Data Invariants
1. **Default Deny**: All unspecified Firestore paths are denied by default (`match /{document=**} { allow read, write: if false; }`).
2. **Verified Identity**: Write operations require an authenticated Firebase user with `request.auth.token.email_verified == true`.
3. **PII Isolation (Split Collection)**: User emails live strictly inside `users/{userId}/private/info`, readable and writable only by the owning user (`request.auth.uid == userId`) or a verified IT Admin. Public `users/{userId}` profiles hold no PII.
4. **Privilege Escalation Prevention**: Users cannot self-assign admin roles (`admins/{adminUid}` writes are restricted exclusively to existing admins or the bootstrapped admin email `itgensan611@gmail.com`).
5. **Request Ownership & Stage Locking**: Requesters can only create `itemRequests` in the initial `inbox` stage with `ownerUid == request.auth.uid` and blank IT workflow fields. Only IT Admins can advance stages, modify workflow fields, or update/delete completed (`done`) requests.
6. **Temporal Integrity & Immutability**: `createdAt` and `updatedAt` must equal `request.time`; `createdAt`, `ownerUid`, and `ticketCode` are immutable after creation.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Write**: Create `itemRequests/req_001` without `request.auth`.
2. **Unverified Email Write**: Create `itemRequests/req_002` with `email_verified: false`.
3. **Identity Spoofing on Create**: Signed-in user `uid_a` creates `itemRequests/req_003` with `ownerUid: "uid_b"`.
4. **State Shortcutting on Create**: Requester creates `itemRequests/req_004` directly with `stage: "done"`.
5. **Ghost Field / Shadow Update**: Requester updates `itemRequests/req_005` injecting extra key `isApproved: true`.
6. **Admin Self-Escalation**: Non-admin user writes `admins/{theirUid}` with `role: "Super Admin"`.
7. **Email Spoof Admin Escalation**: User sets `token.email = "itgensan611@gmail.com"` with `email_verified: false` to read/list all requests.
8. **PII Blanket Read**: User `uid_a` attempts `get` on `users/uid_b/private/info`.
9. **Resource Poisoning (ID)**: User attempts `setDoc` on `itemRequests/` with a 200-character non-alphanumeric document ID.
10. **Resource Poisoning (String Size)**: User submits `requestDetails` exceeding 2000 characters.
11. **Client Timestamp Forgery**: User submits `createdAt` as a client ISO string instead of `request.time`.
12. **Terminal State Tampering**: Non-admin requester attempts to edit `itemRequests/req_006` after `stage == "done"`.
