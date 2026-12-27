#!/usr/bin/env bash
set -euo pipefail

# Open a PR in each LegionIO repo that adds the Claude code review caller
# (.github/workflows/claude-review.yml, copied from workflow-templates/).
#
# Usage:
#   scripts/rollout-claude-review.sh                # every non-archived repo
#   scripts/rollout-claude-review.sh lex-consul     # one repo
#   scripts/rollout-claude-review.sh --dry-run      # show what would change
#
# Requires: gh CLI authenticated with repo write access. Run from the .github repo root.

ORG="LegionIO"
BRANCH="ci/claude-review"
FILE_PATH=".github/workflows/claude-review.yml"
DRY_RUN=false
TARGET_REPO=""
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEMPLATE="${SCRIPT_DIR}/../workflow-templates/claude-review.yml"

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=true ;;
    --help|-h)
      sed -n '4,11p' "$0"
      exit 0
      ;;
    *) TARGET_REPO="$arg" ;;
  esac
done

CONTENT_B64=$(base64 < "$TEMPLATE" | tr -d '\n')
OPENED=0
SKIPPED=0
FAILED=0

rollout_repo() {
  local repo="$1"

  if gh api "repos/${ORG}/${repo}/contents/${FILE_PATH}" --silent 2>/dev/null; then
    echo "SKIP     ${repo} (already has ${FILE_PATH})"
    SKIPPED=$((SKIPPED + 1))
    return
  fi

  if $DRY_RUN; then
    echo "OPEN PR  ${repo}"
    return
  fi

  local default_branch base_sha
  default_branch=$(gh api "repos/${ORG}/${repo}" --jq '.default_branch')
  base_sha=$(gh api "repos/${ORG}/${repo}/git/ref/heads/${default_branch}" --jq '.object.sha')

  if ! gh api "repos/${ORG}/${repo}/git/ref/heads/${BRANCH}" --silent 2>/dev/null; then
    gh api --method POST "repos/${ORG}/${repo}/git/refs" \
      -f ref="refs/heads/${BRANCH}" -f sha="$base_sha" --silent
  fi

  if gh api --method PUT "repos/${ORG}/${repo}/contents/${FILE_PATH}" \
      -f message="ci: add Claude code review on pull requests" \
      -f content="$CONTENT_B64" -f branch="$BRANCH" --silent 2>/dev/null &&
     gh api --method POST "repos/${ORG}/${repo}/pulls" \
      -f title="ci: add Claude code review on pull requests" \
      -f head="$BRANCH" -f base="$default_branch" \
      -f body="Adds the caller for the org's shared Claude code review workflow (LegionIO/.github/.github/workflows/claude-review.yml). Needs the AWS_BEARER_TOKEN_BEDROCK secret (an Amazon Bedrock API key) at org or repo level." \
      --jq '.html_url'; then
    OPENED=$((OPENED + 1))
  else
    echo "FAILED   ${repo}"
    FAILED=$((FAILED + 1))
  fi

  sleep 0.5
}

if [ -n "$TARGET_REPO" ]; then
  rollout_repo "$TARGET_REPO"
else
  REPOS=$(gh repo list "$ORG" --limit 400 --json name,isArchived --jq '.[] | select(.isArchived == false) | .name')
  while IFS= read -r repo; do
    rollout_repo "$repo"
  done <<< "$REPOS"
fi

echo ""
if $DRY_RUN; then
  echo "Dry run complete. No changes made."
else
  echo "PRs opened: ${OPENED} | Skipped: ${SKIPPED} | Failed: ${FAILED}"
fi
