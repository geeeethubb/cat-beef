# Cloud start • public repository

Use a temporary authenticated Linux cloud workspace with Git, Node 24 and Claude Code. Extract the ZIP there. A checkout consumes cloud disk, and your computer does not need a persistent clone. If using Codespaces with an empty repo, initialize a README on GitHub first if required to launch the codespace. In that case follow the existing history path. Do not put tokens in chat or files.

## Instructions for Claude Code on first launch

1. Check git status, git identity, credentials and git ls-remote https://github.com/geeeethubb/cat-beef.git. Never use an unrelated parent repository. The destination is PUBLIC. Only publish intended game files. Inspect diffs for secrets and rights before every save.
2. Empty remote, standalone extracted folder: run bash scripts/sync.sh init. This creates claude/cat-beef. On a completely empty GitHub repository the first pushed branch may become default. Leave default branch changes to Zuyu.
3. Existing history: clone the HTTPS URL into a fresh sibling folder if needed. Fetch origin and switch to claude/cat-beef tracking origin/claude/cat-beef if present, otherwise branch from origin/HEAD. Import the extracted files including dot directories into that checkout, preserving existing work. Resolve overlapping instructions and configuration deliberately. Work at the checkout root. Run bash scripts/sync.sh init. Reload Claude Code there for settings and hooks if necessary.
4. Run node --test. Inspect files, then checkpoint the intended starter kit using the command below. For later saves explicitly name only reviewed project paths.

    bash scripts/sync.sh save "Start Cat Beef" README.md CLAUDE.md AGENTS.md CLOUD.md GAME.md SKILLS.md combat.mjs tests scripts art gallery.html .gitignore .github/workflows/check.yml .claude/settings.json .claude/skills

5. Checkpoint every coherent edit, after tests, before context switches, and about every five minutes of active editing. Label unfinished changes WIP. Run bash scripts/sync.sh push before ending. Show the verified commit hash and any unsaved paths. A Stop hook retries committed work and flags uncommitted files on normal completion. It needs trusted project hooks and network access. Interrupts, crashes and unsaved edits are not covered. No background daemon.
6. If authentication, hooks or push fail, keep the workspace, report the exact failure without credentials and retry when fixed. For divergence fetch and reconcile on the branch. Never force push, reset user changes, or merge automatically. Check git status and remote SHA before retiring the workspace. Disable with git config --local catbeef.enabled false.

Keep reference PNGs once. Exclude renders, dependency caches, secrets and raw captures. Use separate cloud storage for large editable masters and track provenance. The size guard is per file. It does not scan contents for secrets.
