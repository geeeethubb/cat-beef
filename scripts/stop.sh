#!/usr/bin/env bash
cd "$(dirname "$0")/.." || exit 1
[[ $(git config --local --get catbeef.enabled 2>/dev/null) == true ]] || exit 0
if ! bash scripts/sync.sh push >&2; then
 echo 'Checkpoint incomplete. Review git status, save your own safe changes and retry. Report unresolved failures. Never force push.' >&2
 exit 2
fi
