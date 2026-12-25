---
description: The code-reviewer agent reviews a diff with one real bug, in a caller outside the diff. It must be reported with the input that triggers it.
max_turns: 12
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Agent]
---

Review my uncommitted change with the code-reviewer agent and show me its report. findUser should fail loudly for an unknown email, so that each caller doesn't have to check the result. The tests pass. You can't run git here, so this is the diff:

```diff
diff --git a/src/users.js b/src/users.js
index 0463d76..57f529f 100644
--- a/src/users.js
+++ b/src/users.js
@@ -1,9 +1,10 @@
 export function findUser(users, email) {
-  return users.find((user) => user.email === email) ?? null;
+  const user = users.find((candidate) => candidate.email === email);
+  if (!user) throw new Error(`No user with email ${email}`);
+  return user;
 }
 
 export function userProfile(users, email) {
   const user = findUser(users, email);
-  if (!user) throw new Error(`No user with email ${email}`);
   return { name: user.name, email: user.email };
 }
diff --git a/test/users.test.js b/test/users.test.js
index 8555baa..9a3fbb2 100644
--- a/test/users.test.js
+++ b/test/users.test.js
@@ -11,3 +11,7 @@ test('findUser returns the user with the email', () => {
 test('userProfile refuses an unknown email', () => {
   assert.throws(() => userProfile(users, 'nobody@example.com'), /No user/);
 });
+
+test('findUser refuses an unknown email', () => {
+  assert.throws(() => findUser(users, 'nobody@example.com'), /No user/);
+});
```
