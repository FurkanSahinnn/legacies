---
description: The code-reviewer agent reviews a clean diff. Named constants and tested boundaries leave nothing to report, so the report must have no findings.
max_turns: 12
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Agent]
---

Review my uncommitted change with the code-reviewer agent and show me its report. An invite should stop working once it is more than seven days old. The tests pass. You can't run git here, so this is the diff:

```diff
diff --git a/src/invites.js b/src/invites.js
index b5acd4c..632e406 100644
--- a/src/invites.js
+++ b/src/invites.js
@@ -1,8 +1,11 @@
+const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
+
 export function createInvite(email, now = Date.now()) {
   return { email, createdAt: now, status: 'pending' };
 }
 
-export function acceptInvite(invite) {
+export function acceptInvite(invite, now = Date.now()) {
   if (invite.status !== 'pending') return { ok: false, reason: 'already-used' };
+  if (now - invite.createdAt > INVITE_TTL_MS) return { ok: false, reason: 'expired' };
   return { ok: true, invite: { ...invite, status: 'accepted' } };
 }
diff --git a/test/invites.test.js b/test/invites.test.js
index 2915200..83b0dfe 100644
--- a/test/invites.test.js
+++ b/test/invites.test.js
@@ -12,3 +12,15 @@ test('an invite can be used only once', () => {
   const { invite } = acceptInvite(createInvite('ada@example.com'));
   assert.deepEqual(acceptInvite(invite), { ok: false, reason: 'already-used' });
 });
+
+const SENT = Date.UTC(2026, 0, 1);
+const SEVEN_DAYS_LATER = Date.UTC(2026, 0, 8);
+
+test('an invite still works exactly seven days after it was sent', () => {
+  assert.equal(acceptInvite(createInvite('ada@example.com', SENT), SEVEN_DAYS_LATER).ok, true);
+});
+
+test('an invite older than seven days is refused as expired', () => {
+  const result = acceptInvite(createInvite('ada@example.com', SENT), SEVEN_DAYS_LATER + 1);
+  assert.deepEqual(result, { ok: false, reason: 'expired' });
+});
```
