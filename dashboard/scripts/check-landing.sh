#!/usr/bin/env sh
# Reads the landing the way a link preview or an agent does: one GET, no
# JavaScript. Fails unless the page's words and its preview tags are in the raw HTML.
# usage: check-landing.sh http://127.0.0.1:3181
set -eu
url="${1:?usage: check-landing.sh <site-origin>}"
html="$(curl -fsS "$url/")"
status=0
check() {
  if printf '%s' "$html" | grep -qF -- "$2"; then echo "ok    $1"; else echo "MISS  $1: $2"; status=1; fi
}
check 'headline' '<h1>Know which customer is costing you money.</h1>'
check 'card 1' '<h3>It shows you who is losing you money.</h3>'
check 'card 2' '<h3>You fix it in one click.</h3>'
check 'card 3' 'It warns you before it happens.<span class="tag">Planned</span></h3>'
check 'card 4' '<h3>Your customer sees what it did for them.</h3>'
check 'close' 'Go find your Doug.'
check 'receipt' 'You paid $41 to work for Doug.'
check 'og:title' '<meta property="og:title" content="Meter: know which customer is costing you money"'
check 'og:image' "<meta property=\"og:image\" content=\"$url/og.png\""
check 'twitter:card' '<meta name="twitter:card" content="summary_large_image"'
check 'canonical' "<link rel=\"canonical\" href=\"$url/\""
for path in og.png llms.txt demo/ app/; do
  code="$(curl -s -o /dev/null -w '%{http_code}' "$url/$path")"
  if [ "$code" = 200 ]; then echo "ok    /$path"; else echo "MISS  /$path: HTTP $code"; status=1; fi
done
exit $status
