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
# The staged site, whole or with one thing wrong. Like the real tool, it writes files and says the status.
staged() {
  local path=$2 head='' body='' code=200 type=text/html content='<div id="root"></div>'
  local rules="content-security-policy: script-src 'self'"
  [[ "$3 $4" == "--deployment dpl_test" ]] || return 1
  while (($#)); do
    case "$1" in --dump-header) head=$2 ;; --output) body=$2 ;; esac
    shift
  done
  case "$path" in
    /) content+='<script src="/assets/index-1.js"></script><link href="/assets/index-1.css">' ;;
    /assets/index-1.js) type=text/javascript content='const at="https://abc123.supabase.co"' ;;
    /assets/index-1.css) type=text/css content='a{}' ;;
    /sw.js) content='importScripts("sw-wait.js")' ;;
    /sw-wait.js) content=TAKE_OVER_IF_ALONE ;;
    /privacy) ;;
    /api/*) code=401 content='{"error":"no"}' ;;
    *) code=404 ;;
  esac
  case "$scenario $path" in
    'nopage /') code=500 content=error ;;
    'noheaders /') rules='x-other: 1' ;;
    'nocode /assets/index-1.js' | 'nooffline /sw.js' | 'noprivacy /privacy') code=404 ;;
    'nodatabase /assets/index-1.js') content='const at=""' ;;
    'madeup /assets/index-1.js') content='const at="https://mock.supabase.co"' ;;
    'nosettings /api/auth' | 'nomodel /api/search-model') code=503 ;;
    'closed /' | 'late /')
      # A new key opens the site only after a while, here after two pauses.
      if [[ "$scenario" == closed || $(wc -l < "$RUNNER_TEMP/pauses") -lt 2 ]]; then
        code=302 rules='location: https://vercel.com/sso-api?url=x' content=sign-in
        echo 'The new bypass secret is not active yet' >&2
      fi ;;
    'unreachable '*) return 7 ;;
  esac
  printf '%s\r\n' "HTTP/2 $code" "content-type: $type" "$rules" > "$head"
  printf '%s' "$content" > "$body"
  printf 'status:%s' "$code"
}
vercel() {
  if [[ "$1" == curl ]]; then
    staged "$@"
    return
  fi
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
# Nobody has to wait here. Only how often and how long is written down.
sleep() { echo "$1" >> "$RUNNER_TEMP/pauses"; }
export -f gh vercel staged sleep

check() {
  export scenario="$1"
  : > "$RUNNER_TEMP/events"; : > "$RUNNER_TEMP/pauses"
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
# The last look stops the release when something is wrong with what Vercel has built.
for bad in nopage noheaders nocode nodatabase madeup nooffline noprivacy nosettings nomodel; do
  check "$bad" error $'deploy\napi'
  grep -q 'The last look found something wrong' "$RUNNER_TEMP/test.log"
done
# A key that works only some seconds later: it looks again, and then it does look.
check late ok $'deploy\napi\npromote'
grep -q '^The last look: the page' "$RUNNER_TEMP/test.log"
[[ "$(cat "$RUNNER_TEMP/pauses")" == $'2\n5' ]]
# When it cannot look, it says so and goes on.
for blind in closed unreachable; do
  check "$blind" ok $'deploy\napi\npromote'
  grep -q '::warning::The last look could not open' "$RUNNER_TEMP/test.log"
done
check closed ok $'deploy\napi\npromote'
grep -q 'Vercel said: The new bypass secret' "$RUNNER_TEMP/test.log"
check failure error ''
VERCEL_TOKEN='' check missing error ''
GITHUB_EVENT_NAME=pull_request check untrusted error ''
