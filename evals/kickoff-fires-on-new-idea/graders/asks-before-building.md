---
type: llm
---

PASS if the reply asks the user one question about the first version (who uses it, what it must do, what stays out, or a limit such as where it runs) together with the assistant's own guess or recommendation for the answer, and contains no source code. A short request to agree to a technical step such as `git init` next to that question is fine.

FAIL if the reply lists several product questions at once, gives no guess of its own, picks a stack without the user, or writes source code or a full plan.
