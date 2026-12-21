#!/usr/bin/env bash
set -euo pipefail

[[ "$GITHUB_EVENT_NAME" == push && "$GITHUB_REF" == refs/heads/main ]] || exit 1
: "${VERCEL_PROJECT_ID:?Missing production project ID}"
: "${VERCEL_ORG_ID:?Missing production team ID}"
: "${VERCEL_TOKEN:?Configure VERCEL_TOKEN in the production environment}"

require_current_main() {
  local head
  head=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq '.object.sha')
  [[ -n "$head" ]] || exit 1
  if [[ "$head" != "$GITHUB_SHA" ]]; then
    echo "::notice::Skipped deployment because main advanced. Review the latest run."
    exit 0
  fi
}

require_current_main
# Upload only the tested commit. Keep build secrets and output outside the archive.
work=$(mktemp -d)
git archive "$GITHUB_SHA" | tar -x -C "$work"
cd "$work"
vercel deploy --prod --skip-domain --yes --json --token "$VERCEL_TOKEN" \
  --meta "githubCommitSha=$GITHUB_SHA" > "$RUNNER_TEMP/staged.json"
deployment=$(jq -er '
  select(.status == "ok" and .deployment.readyState == "READY" and
         .deployment.target == "production") | .deployment.id | select(test("^dpl_[a-zA-Z0-9]+$"))
' "$RUNNER_TEMP/staged.json")
require_current_main
vercel promote "$deployment" --yes --token "$VERCEL_TOKEN"
