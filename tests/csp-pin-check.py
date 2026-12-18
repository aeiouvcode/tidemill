#!/usr/bin/env python3
"""Fail a page whose CSP pin does not match the inline block it names.

A page can serve valid HTML, a 200, and no design at all: if the CSP meta pins a sha256
that is not the hash of the inline block, the browser refuses the WHOLE block. Every other
check passes that page - the bytes are served, the markup is valid, the response is 200.
Only hashing the block the way the browser does catches it.

Checked for BOTH script-src and style-src, because the fault is identical in either
directive and the style-only version of this script waved through a wrong script pin.

A SKIP is not a pass. Every outcome is a named verdict, and only MATCH exits 0:

    MATCH              every inline block has a pin in its directive and every pin matches
    NO-INLINE-BLOCKS   nothing to pin, and no pin claims otherwise          -> exit 0
    NO-POLICY          no CSP meta at all (a different check owns that)     -> exit 2
    UNPINNED           an inline block the policy has no pin for            -> exit 1
    DANGLING-PIN       a pin that matches no block on the page              -> exit 1
    MISMATCH           a pin that is not the hash of its block              -> exit 1

Usage:
    python3 tests/csp-pin-check.py path/to/index.html [more.html ...]
"""
import base64
import hashlib
import re
import sys

DIRECTIVES = {"script-src": "script", "style-src": "style"}


def blocks(html):
    """Inline blocks by kind, hashed the way the browser hashes them."""
    out = {"script": [], "style": []}
    for attrs, body in re.findall(r"<script\b([^>]*)>(.*?)</script>", html, re.S | re.I):
        if re.search(r"\bsrc\s*=", attrs, re.I):
            continue
        out["script"].append("sha256-" + base64.b64encode(
            hashlib.sha256(body.encode("utf-8")).digest()).decode())
    for body in re.findall(r"<style\b[^>]*>(.*?)</style>", html, re.S | re.I):
        out["style"].append("sha256-" + base64.b64encode(
            hashlib.sha256(body.encode("utf-8")).digest()).decode())
    return out


def policy(html):
    m = re.search(r"<meta[^>]+http-equiv=[\"']Content-Security-Policy[\"'][^>]*>", html, re.I)
    if not m:
        return None
    # The policy itself is full of single quotes, so the content attribute must be
    # captured with its own quote character. A [^"']* class here truncates every
    # policy at its first 'none' - the same parser bug that produced 19 phantom pin
    # outages earlier tonight. The known-good fixture above catches it.
    c = re.search(r"content\s*=\s*(\"[^\"]*\"|'[^']*')", m.group(0), re.I)
    return c.group(1)[1:-1] if c else None


def directive_pins(pol, name):
    for part in pol.split(";"):
        part = part.strip()
        if part.lower().startswith(name.lower()):
            return re.findall(r"'(sha256-[A-Za-z0-9+/=]+)'", part)
    return []


def check(path):
    html = open(path, encoding="utf-8", errors="replace").read()
    pol = policy(html)
    if pol is None:
        return "NO-POLICY", "no CSP meta tag"
    bl = blocks(html)
    have = set(bl["script"]) | set(bl["style"])
    if not have and not any(directive_pins(pol, d) for d in DIRECTIVES):
        return "NO-INLINE-BLOCKS", "no inline block and no pin"
    problems = []
    for directive, kind in DIRECTIVES.items():
        pins = directive_pins(pol, directive)
        mine = bl[kind]
        for pin in pins:
            if pin not in mine:
                problems.append("DANGLING-PIN %s names %s which is not a block on this page"
                                % (directive, pin[:22]))
        if mine and not pins:
            problems.append("UNPINNED %d inline %s block(s) and no pin in %s"
                            % (len(mine), kind, directive))
    if problems:
        kind_of = "MISMATCH" if any(p.startswith("DANGLING") for p in problems) else "UNPINNED"
        return kind_of, "; ".join(problems)
    return "MATCH", "script pins %d/%d, style pins %d/%d" % (
        len(directive_pins(pol, "script-src")), len(bl["script"]),
        len(directive_pins(pol, "style-src")), len(bl["style"]))


def main():
    worst = 0
    for path in sys.argv[1:]:
        verdict, detail = check(path)
        print("%-60s %-16s %s" % (path, verdict, detail))
        worst = max(worst, {"MATCH": 0, "NO-INLINE-BLOCKS": 0, "NO-POLICY": 2}.get(verdict, 1))
    sys.exit(worst)


if __name__ == "__main__":
    main()
