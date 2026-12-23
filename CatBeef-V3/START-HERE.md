# CAT BEEF • From readable buttons to expressive cats

Open gallery.html for the three new visual targets. This is an overlay for geeeethubb/cat-beef. Keep it outside the public game bundle. The only implemented game change is the repeat-Duck rule and its tests. The art, UI, acting and other improvements are a brief for Claude.

## Paste in Claude Code

> Read this kit's START-HERE.md, review/PLAYTEST.md and PROMPTS.md. Inspect all three art files at full size. Work through the prompts in order, implementing and testing the changes in the existing Cat Beef checkout. Start by integrating 8ff159c38041e92860cc15640f6801f131b9cbc2 from origin/claude/cat-beef. Preserve my local work. Keep classic mode intact. Play through the actual browser controls and show me before/after evidence. Continue reviewed GitHub checkpoints on the existing branch, no force pushes or deployment. Prioritize a responsive Duck and convincingly feline silhouettes above new content.

## Update the running build safely

Check git status, git branch --show-current and git remote -v. Fetch origin claude/cat-beef. Verify the expected repository. If the commit is already an ancestor of HEAD, skip import. On a clean, behind-only claude/cat-beef branch use git merge --ff-only origin/claude/cat-beef. Preserve dirty or divergent work and reconcile in a separate worktree if necessary. Do not discard changes. Verify the commit with git merge-base --is-ancestor 8ff159c38041e92860cc15640f6801f131b9cbc2 HEAD. Restart Vite if needed.

Offline fallback only: from the checkout based on 63b0df5, run git apply --check with the path to tests/repeat-duck.patch and apply once if clean. Never apply on top of the commit. Run node --test tests/beginner.test.ts tests/pads.test.ts tests/prompts.test.ts, then full repo checks and a production build. No production bundle or installed dependencies included.
