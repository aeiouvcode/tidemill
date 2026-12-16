#!/bin/sh
# tools/verify-all.sh - every gate this lane has, at the widths that gate actually claims, one verdict per gate.
#
# Four gates that only run when someone remembers to run them are four gates that will eventually not run, so this is the one
# command a fresh clone needs. It runs against any URL: the live page, a local server, or a staged copy.
#
#   sh tools/verify-all.sh                                  # the live page
#   sh tools/verify-all.sh --url http://127.0.0.1:8931/index.html
#
# WIDTHS ARE THE GATE'S OWN CLAIM, NOT A DEFAULT. A gate that has never been given a width flag is run at its own viewport and
# SAID SO, rather than being handed a width here that nobody has ever checked it at - that would be a green light from a
# geometry the gate was never written for.
#
# Exit 0 when every gate passes, 1 when any fails, 2 when a gate could not run at all.
set -u
URL="https://aeiouvcode.github.io/tidemill/index.html"
[ "${1:-}" = "--url" ] && { URL="${2:-}"; }
[ -z "$URL" ] && { echo "usage: sh tools/verify-all.sh [--url URL]"; exit 2; }

# The linked town the supports gate measures: land at level 0 with three blocks floating at levels 3, 4 and 5 over open water.
# It is a link, so it is the exact shape a shared town arrives in.
SUPPORT_TOWN='#g11.CIAACJAACKAAD0FJELEGHBAAHSAAIIDE'

HERE=$(cd "$(dirname "$0")" && pwd)
FAILED=0; RAN=0; BLOCKED=0

# PASS IS THE GATE'S EXIT CODE, NOT A WORD IN ITS OUTPUT. Two of these gates print a verdict that starts with a lowercase
# sentence, and judging by the text marked them FAIL when they had passed - a green light read backwards is the same defect as
# a red one ignored. The verdict text is carried beside the code for the reader; the code decides.
emit() {  # emit <label> <width> <rc> <verdict>
  RAN=$((RAN+1))
  if [ "$3" -eq 0 ]; then
    printf '%-10s %-9s PASS   %s\n' "$1" "$2" "$(printf '%s' "$4" | cut -c1-96)"
  else
    FAILED=$((FAILED+1)); printf '%-10s %-9s FAIL   %s\n' "$1" "$2" "$(printf '%s' "$4" | cut -c1-200)"
  fi
}
run() {  # run <label> <widths...> -- <command...>
  label=$1; shift
  widths=""; while [ "${1:-}" != "--" ]; do widths="$widths $1"; shift; done; shift
  for w in $widths; do
    vw=${w%x*}; vh=${w#*x}
    out=$("$@" --url "$URL" --w "$vw" --h "$vh" 2>&1); rc=$?
    verdict=$(printf '%s' "$out" | grep -oE '(FRAMING RESULT: [A-Z]+|"verdict": "[^"]{0,90})' | tail -1 | sed 's/FRAMING RESULT: //; s/"verdict": "//')
    [ -z "$verdict" ] && verdict="NO VERDICT PRINTED (exit $rc)"
    emit "$label" "$w" "$rc" "$verdict"
  done
}

echo "verify-all: $URL"
echo
run framing 390x844 844x390 667x375 320x568 -- node "$HERE/verify-framing.mjs"
run targets 390x844 844x390 667x375 320x568 -- node "$HERE/verify-targets.mjs"
run palette 390x844 844x390 320x568 -- node "$HERE/verify-palette.mjs"
# reach: every colour must be reachable with a gesture the page routes, at every width the page claims
run reach   390x844 844x390 667x375 320x568 -- node "$HERE/verify-reach.mjs"

# These two have no width flag. They are run at the viewport each one sets for itself and labelled that way, because handing
# them a width here would be inventing a check nobody has made.
for g in gesture share; do
  out=$(node "$HERE/verify-$g.mjs" --url "$URL" 2>&1); rc=$?
  verdict=$(printf '%s' "$out" | grep -oE '"verdict": "[^"]{0,90}' | tail -1 | sed 's/"verdict": "//')
  [ -z "$verdict" ] && verdict="NO VERDICT PRINTED (exit $rc)"
  emit "$g" "own" "$rc" "$verdict"
done

# Supports has two arms: the default town must draw nothing, and the linked town must draw a stilt under each floating block.
for arm in "0:" "3:$SUPPORT_TOWN"; do
  expect=${arm%%:*}; hash=${arm#*:}
  if [ -n "$hash" ]; then
    out=$(node "$HERE/verify-supports.mjs" --url "$URL" --hash "$hash" --expect "$expect" 2>&1)
  else
    out=$(node "$HERE/verify-supports.mjs" --url "$URL" --expect "$expect" 2>&1)
  fi
  rc=$?
  verdict=$(printf '%s' "$out" | grep -oE '"verdict": "[^"]{0,90}' | tail -1 | sed 's/"verdict": "//')
  [ -z "$verdict" ] && verdict="NO VERDICT PRINTED (exit $rc)"
  emit "supports/$expect" "own" "$rc" "$verdict"
done

echo
echo "verify-all: $RAN checks, $FAILED failed"
[ "$FAILED" -eq 0 ] && exit 0 || exit 1
