---
'hoot': minor
---

`Merge into <branch> ▸` in a worktree's menus becomes `Merge into <branch> & Delete ▸`, whose agent then deletes the worktree and its branch too; it and `Delete ▸` close the worktree's sessions as they start and delete their own session once neither the worktree nor its branch is left and the agent has finished, and a merge makes the worktree's issue Done once the worktree is gone.
