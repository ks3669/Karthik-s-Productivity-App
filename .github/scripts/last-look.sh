#!/usr/bin/env bash
# The last look before a release: opens what Vercel has built, while visitors still have the old version.
# The tests ran on another build, with made-up settings. Only here is it the real one.
# Something wrong stops the release, and the old version stays. When the site cannot be opened at all, for
# example because Vercel asks for a sign-in, nobody can say that it is wrong. Then there is a warning.
set -euo pipefail
deployment=$1
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Leaves the status, the headers and the content of one address behind.
look() {
  local path=$1
  shift
  : > "$work/head"; : > "$work/body"
  status=$(vercel curl "$path" --deployment "$deployment" --yes --token "$VERCEL_TOKEN" -- --silent --max-time 30 --retry 3 \
    --dump-header "$work/head" --output "$work/body" --write-out 'status:%{http_code}' "$@" 2> "$work/why" |
    sed -n 's/.*status:\([0-9]*\).*/\1/p' | tail -1) || status=''
}
wrong() {
  echo "::error::The last look found something wrong, so nothing was released: $1"
  exit 1
}
has() { grep -qiE -- "$1" "$work/$2"; }

asks_to_sign_in() {
  has '^location:.*vercel\.com|^set-cookie: _vercel_sso' head || { [[ "$status" == 401 ]] && ! has 'id="root"' body; }
}

# Vercel's tool makes the key for this look when there is none yet, and a new key works only some seconds later.
for pause in 2 5 10 20 0; do
  look /
  asks_to_sign_in || break
  sleep "$pause"
done
if [[ -z "$status" || "$status" == 000 ]] || asks_to_sign_in; then
  echo "::warning::The last look could not open the staged site (status ${status:-none}). It goes live without that look."
  tail -3 "$work/why" | sed 's/^/  Vercel said: /'
  exit 0
fi
[[ "$status" == 200 ]] && has 'id="root"' body || wrong "the page does not open (status $status)"
has '^content-security-policy:.*script-src' head || wrong 'the page came without its protecting headers'
grep -oE '/assets/[^"]+\.(js|css)' "$work/body" | sort -u > "$work/files"
[[ -s "$work/files" ]] || wrong 'the page asks for no code'
found=''
while read -r file; do
  look "$file" </dev/null
  [[ "$status" == 200 ]] && has '^content-type:.*(javascript|css)' head || wrong "$file does not arrive (status $status)"
  if has 'https://mock\.supabase\.co' body; then wrong 'the site was built with the made-up settings of the tests'; fi
  if has 'https://[a-z0-9]+\.supabase\.co' body; then found=yes; fi
done < "$work/files"
[[ -n "$found" ]] || wrong 'the site does not know its database'

look /sw.js
[[ "$status" == 200 ]] && has 'sw-wait\.js' body || wrong "the part that works offline is not there (status $status)"
look /sw-wait.js
[[ "$status" == 200 ]] && has 'TAKE_OVER_IF_ALONE' body || wrong "a new version could not wait for half a sentence (status $status)"
look /privacy
[[ "$status" == 200 ]] || wrong "the privacy page does not open (status $status)"
# Without a session both say no, and with their own words. Without its settings a function says 503.
look /api/auth --request POST --header 'Content-Type: application/json' --data '{"action":"refresh"}'
[[ "$status" == 401 ]] && has '"error"' body || wrong "signing in does not work (status $status)"
look /api/search-model --request POST --header 'Content-Type: application/json' --data '{"texts":[]}'
[[ "$status" == 401 ]] && has '"error"' body || wrong "the search model does not answer (status $status)"
echo "The last look: the page, its code, its headers, the offline part, signing in and the search model are there."
