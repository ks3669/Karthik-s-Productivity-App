#!/usr/bin/env bash
# No network calls or real tokens. Use the checked-out commit for git archive.
set -euo pipefail
export GITHUB_RUN_ID=123 GITHUB_RUN_ATTEMPT=2
export GITHUB_EVENT_NAME=push GITHUB_REF=refs/heads/main GITHUB_REPOSITORY=test/app
GITHUB_SHA=$(git rev-parse HEAD)
export GITHUB_SHA VERCEL_TOKEN=fake VERCEL_ORG_ID=test VERCEL_PROJECT_ID=test
RUNNER_TEMP=$(mktemp -d)
export RUNNER_TEMP
trap 'rm -rf "$RUNNER_TEMP"' EXIT

gh() {
  if [[ "$scenario" == failure ]]; then return 1; fi
  if [[ "$scenario" == stale || ( "$scenario" == advanced && -s "$RUNNER_TEMP/events" ) ]]; then
    echo newer
  else
    echo "$GITHUB_SHA"
  fi
}
vercel() {
  echo "$1" >> "$RUNNER_TEMP/events"
  if [[ "$1" == deploy ]]; then
    [[ " $* " == *" --skip-domain "* && " $* " == *" releaseRun=123-2 "* ]] || return 1
    [[ "$scenario" != stagefailure ]] || return 4
    echo "non-JSON CLI output"
  elif [[ "$1" == api ]]; then
    [[ "$2" == *"meta-releaseRun=123-2&"* ]] || return 1
    local sha="$GITHUB_SHA" run=123-2 state=READY project=test
    case "$scenario" in
      broken) echo '{}'; return ;;
      mismatch) sha=other ;;
      retry) run=123-1 ;;
      wrongproject) project=other ;;
      building) state=BUILDING ;;
    esac
    jq -n --arg sha "$sha" --arg run "$run" --arg state "$state" --arg project "$project" \
      --arg scenario "$scenario" '
      {deployments: [{uid:"dpl_test", projectId:$project, readyState:$state, target:"production",
        meta:{githubCommitSha:$sha, releaseRun:$run}}]} |
      if $scenario == "duplicate" then .deployments += .deployments else . end'
  else
    [[ "$1" == promote && "$2" == dpl_test ]]
  fi
}
export -f gh vercel

check() {
  export scenario="$1"
  : > "$RUNNER_TEMP/events"
  local result=ok
  bash .github/scripts/release.sh > "$RUNNER_TEMP/test.log" 2>&1 || result=error
  [[ "$result" == "$2" && "$(cat "$RUNNER_TEMP/events")" == "$3" ]] || {
    echo "Failed release test: $scenario"
    exit 1
  }
  echo "Passed: $scenario"
}
check current ok $'deploy\napi\npromote'
check stale ok ''
check advanced ok $'deploy\napi'
check stagefailure error deploy
for bad in broken mismatch retry wrongproject building duplicate; do
  check "$bad" error $'deploy\napi'
done
check failure error ''
VERCEL_TOKEN='' check missing error ''
GITHUB_EVENT_NAME=pull_request check untrusted error ''
