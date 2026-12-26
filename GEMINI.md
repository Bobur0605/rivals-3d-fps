---
description: Always include ready-to-copy Git commit and push commands after making code updates.
---

# Post-Update Git Push Commands

After making code or configuration updates in this project, always include a concise, ready-to-copy Git command block at the end of the final response so the user can commit and push the changes immediately:

- Show `git add` (with explicit paths or scoped directories), a clear `git commit -m "..."` message summarizing the update, and `git push origin <current-branch>` (default `main`).
- Do not automatically run `git push` unless the user explicitly asks to push.
- Never include ignored or secret files (such as `.env` or local runtime data) in explicit `git add` commands.
