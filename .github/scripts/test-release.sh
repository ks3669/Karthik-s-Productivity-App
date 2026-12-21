#!/usr/bin/env bash
# No network calls or real tokens. Use the checked-out commit for git archive.
set -euo pipefail
export GITHUB_EVENT_NAME=push GITHUB_REF=refs/heads/main GITHUB_REPOSITORY=test/app
GITHUB_SHA=$(git rev-parse HEAD)
export GITHUB_SHA VERCEL_TOKEN=fake VERCEL_ORG_ID=test VERCEL_PROJECT_ID=test
RUNNER_TEMP=$(mktemp -d)
export RUNNER_TEMP
trap 'rm -rf "$RUNNER_TEMP"' EXIT

gh() {
  if [[ "$scenario" == failure ]]; then return 1; fi
  if [[ "$scenario" == stale || ( "$scenario" == advanced && -f "$RUNNER_TEMP/staged.json" ) ]]; then
    echo newer
  else
    echo "$GITHUB_SHA"
  fi
}
vercel() {
  echo "$1" >> "$RUNNER_TEMP/events"
  if [[ "$1" == deploy ]]; then
    [[ " $* " == *" --skip-domain "* ]] || return 1
    if [[ "$scenario" == broken ]]; then echo '{}'; return; fi
    echo '{"status":"ok","deployment":{"readyState":"READY","target":"production","id":"dpl_test"}}'
  else
    [[ "$1" == promote && "$2" == dpl_test ]]
  fi
}
export -f gh vercel

check() {
  export scenario="$1"
  : > "$RUNNER_TEMP/events"
  rm -f "$RUNNER_TEMP/staged.json"
  local result=ok
  bash .github/scripts/release.sh || result=error
  [[ "$result" == "$2" && "$(cat "$RUNNER_TEMP/events")" == "$3" ]] || {
    echo "Failed release test: $scenario"
    exit 1
  }
  echo "Passed: $scenario"
}
check current ok $'deploy\npromote'
check stale ok ''
check advanced ok deploy
check broken error deploy
check failure error ''
VERCEL_TOKEN='' check missing error ''
GITHUB_EVENT_NAME=pull_request check untrusted error ''
