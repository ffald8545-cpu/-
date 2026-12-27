# Security Specification — تطبيق مُرتَّب

## 1. Data Invariants
1. Every document inside `/users/{userId}` and its subcollections (`chapters`, `questions`, `summaries`, `preferences`) belongs exclusively to `userId` (`ownerId == request.auth.uid && request.auth.uid == userId`).
2. No unauthenticated or cross-user read, list, create, update, or delete is permitted.
3. No email addresses, phone numbers, or other PII are persisted in Firestore.
4. All writes require `request.auth.token.email_verified == true`.
5. Every document ID (`userId`, `chapterId`, `questionId`, `summaryId`, `prefId`) matches `^[a-zA-Z0-9_\-]+$` and has length `<= 128`.
6. Every question and summary references an existing `chapterId` inside the same user's `/users/{userId}/chapters` collection (`existsAfter` verified).
7. `ownerId` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
8. All arrays are strictly size-bounded and first-element type-checked (`subtopics <= 20`, `options <= 8`, `keyPoints <= 12`).
9. Updates follow explicit action allowlists using `affectedKeys().hasOnly(...)` combined with the full `isValid*` validator.

## 2. The Dirty Dozen Payloads (Expected: PERMISSION_DENIED)
1. **Cross-user read**: User B attempts `get /users/userA/questions/q1`.
2. **Cross-user list**: User B attempts `list /users/userA/summaries`.
3. **Owner spoofing on create**: User A creates `/users/userA/questions/q1` with `ownerId: "userB"`.
4. **Shadow/ghost field on create**: User A creates `/users/userA/chapters/c1` with extra `isAdmin: true`.
5. **Shadow/ghost field on update**: User A updates `/users/userA/questions/q1` adding `verified: true`.
6. **Unverified email write**: User A with `email_verified: false` creates `/users/userA/summaries/s1`.
7. **ID poisoning**: User A creates `/users/userA/questions/invalid id$%#` or an ID > 128 chars.
8. **Forged timestamp**: User A creates `/users/userA/chapters/c1` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
9. **Immutable owner mutation**: User A updates `/users/userA/questions/q1` changing `ownerId`.
10. **Oversized prompt payload**: User A creates `/users/userA/questions/q1` with `prompt` of 5000 chars (`> 2500`).
11. **Unbounded array poisoning**: User A creates `/users/userA/chapters/c1` with 25 `subtopics` (`> 20`).
12. **Orphaned question**: User A creates `/users/userA/questions/q1` referencing non-existent `chapterId: "missing-ch"`.
