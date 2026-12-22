#!/usr/bin/env bash
set -euo pipefail
export GIT_TERMINAL_PROMPT=0
cd "$(dirname "$0")/.."
url=https://github.com/geeeethubb/cat-beef.git
branch=claude/cat-beef
fail(){ echo "$*" >&2; exit 1; }
mode=${1:-push}
if [[ $mode == init ]]; then
  [[ -f GAME.md && -f combat.mjs ]] || fail "Missing project"
  if ! git rev-parse --git-dir >/dev/null 2>&1; then
    [[ -z $(git ls-remote "$url") ]] || fail "Remote has history. Clone it and import the kit on the development branch."
    git init -b "$branch"
  fi
fi
prefix=$(git rev-parse --show-prefix) || fail "Not a git checkout"
[[ -z $prefix ]] || fail "Open the project root"
if [[ $mode == init ]] && ! git remote | grep -qx origin; then git remote add origin "$url"; fi
[[ $(git remote get-url origin) == "$url" && $(git remote get-url --push --all origin) == "$url" ]] || fail "Incorrect remote. Do not overwrite."
[[ $(git branch --show-current) == "$branch" ]] || fail "Use claude/cat-beef"
if [[ $mode == init ]]; then git config --local catbeef.enabled true; exit; fi
[[ $(git config --local --get catbeef.enabled || true) == true ]] || fail "Run init first"
if [[ $mode == save ]]; then
  [[ $# -ge 3 ]] || fail "save message paths..."
  msg=$2; shift 2
  git diff --cached --quiet || fail "Review existing staged changes"
  git add -- "$@"
  if ! git diff --cached --quiet; then
    git diff --cached --check
    while IFS= read -r -d '' f; do
      case "/$f" in */.env*|*.pem|*.key|*.p12|*/credentials*|*/secrets*|*.mp4|*.zip|*/.npmrc|*/.ssh/*) fail "Excluded path $f";; esac
      [[ $(git cat-file -s ":$f") -lt 10000000 ]] || fail "Oversized file $f"
    done < <(git diff --cached --name-only --diff-filter=ACMRT -z)
    git commit -m "$msg"
  fi
fi
head=$(git rev-parse HEAD)
remote(){ git ls-remote origin "refs/heads/$branch" | cut -f1; }
if [[ $(remote) != "$head" ]]; then git push -u origin "HEAD:refs/heads/$branch"; fi
[[ $(remote) == "$head" ]] || fail "Remote hash mismatch"
echo "Verified $head"
[[ -z $(git status --porcelain) ]] || fail "Unsaved work remains. Inspect and checkpoint."
