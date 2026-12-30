#!/usr/bin/env bash
# Unified CI verification gate (mobile + server + desktop + guards). Any failure stops PR approval.
set -euo pipefail
npm run ci:verify
