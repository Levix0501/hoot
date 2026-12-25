---
'hoot': minor
---

A folder outside Git becomes a repository as you create its project, without a question first: Hoot adds a `.gitignore` that leaves out secrets, dependencies and build output, unless the folder has one, and makes the first commit; where Git is missing, the dialog offers to install it, and the folder becomes a repository once you need a worktree.
