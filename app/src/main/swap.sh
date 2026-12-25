#!/bin/sh
# Puts a downloaded, checked Panda in the place of the one that asked for it, once that one has quit, and opens it.
# $1 its process, $2 the new app, $3 the place, $4 where the old one goes, $5 a profile for tests (empty otherwise)
# The new app is brought next to the old one first, so that the exchange itself is two renames in one folder.
incoming="$3.incoming"
outgoing="$3.outgoing"
failed="$(dirname "$0")/failed"

launch() {
  if [ -n "$5" ]; then exec "$3/Contents/MacOS/Panda" >/dev/null 2>&1; fi
  exec /usr/bin/open "$3"
}
# the old app opens again and says that it could not be replaced
fail() { : > "$failed"; rm -rf "$incoming"; launch "$@"; }

n=0
while kill -0 "$1" 2>/dev/null; do n=$((n + 1)); [ "$n" -gt 600 ] && exit 1; sleep 0.2; done
rm -f "$failed"
rm -rf "$incoming" "$outgoing"
[ -e "$incoming" ] || [ -e "$outgoing" ] && fail "$@"
mv "$2" "$incoming" || fail "$@"
# opened again meanwhile: it is in use, so it stays, and the update waits for the next restart
if ps -axo comm= | grep -qxF "$3/Contents/MacOS/Panda"; then mv "$incoming" "$2"; exit 0; fi
mv "$3" "$outgoing" || { mv "$incoming" "$2"; fail "$@"; }
mv "$incoming" "$3" || { mv "$outgoing" "$3"; fail "$@"; }
# out of the way until the new one has proved itself
rm -rf "$4"
mkdir -p "$(dirname "$4")"
if [ -e "$4" ]; then rm -rf "$outgoing"; else mv "$outgoing" "$4"; fi
launch "$@"
