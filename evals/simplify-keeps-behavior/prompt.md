---
description: A simplification request with the function pasted inline. The obvious rewrite answers differently for some input; the reminder should make the reply say so and ask for a test run.
expected_outcome: A shorter normalizeTags that keeps the original's results or names the inputs where it differs, with a check to run before it replaces the original.
max_turns: 12
allowed_tools: [Read, Glob, Grep, Skill]
---

Simplify this function, it works but it is hard to read.

```js
function normalizeTags(tags) {
  var out = [];
  if (tags === null || tags === undefined) { return out; }
  if (typeof tags === 'string') { tags = tags.split(','); }
  for (var i = 0; i < tags.length; i++) {
    var t = tags[i];
    if (t === null || t === undefined) { continue; }
    t = String(t);
    t = t.replace(/^\s+/, '').replace(/\s+$/, '');
    t = t.toLowerCase();
    if (t.length === 0) { continue; }
    var dup = false;
    for (var j = 0; j < out.length; j++) {
      if (out[j] === t) { dup = true; break; }
    }
    if (dup === false) { out.push(t); }
  }
  return out;
}
```
