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
# Identify this attempt independently of the CLI's display format.
release_id="${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
vercel deploy --prod --skip-domain --yes --token "$VERCEL_TOKEN" \
  --meta "githubCommitSha=$GITHUB_SHA" --meta "releaseRun=$release_id" >/dev/null || {
  echo "::error::Vercel staging failed. Check the project build log."
  exit 1
}

echo "Checking staged deployment for $GITHUB_SHA (run $release_id)"
query="/v6/deployments?projectId=$VERCEL_PROJECT_ID&target=production&meta-releaseRun=$release_id&limit=2"
if ! deployment=$(vercel api "$query" --token "$VERCEL_TOKEN" |
  jq -er --arg project "$VERCEL_PROJECT_ID" --arg sha "$GITHUB_SHA" --arg run "$release_id" '
    .deployments | select(length == 1) | .[0] |
    select(.projectId == $project and .meta.githubCommitSha == $sha and
           .meta.releaseRun == $run and .target == "production" and .readyState == "READY") |
    .uid | select(test("^dpl_[a-zA-Z0-9]+$"))
  '); then
  echo "::error::Could not verify exactly one ready deployment for this project, commit and run. No promotion attempted."
  exit 1
fi
bash .github/scripts/last-look.sh "$deployment"
require_current_main
echo "Promoting verified deployment $deployment"
vercel promote "$deployment" --yes --token "$VERCEL_TOKEN"
