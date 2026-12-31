#!/bin/bash
# Try the order form with REAL emails, without putting anything live.
# The key is hidden while you paste it, and it is never saved to a file.
cd "$(dirname "$0")" || exit 1
printf 'Paste your Resend key and press Return (it stays hidden): '
read -rs RESEND_API_KEY; echo
export RESEND_API_KEY
exec "$(command -v node || echo /opt/homebrew/bin/node)" dev.mjs --real
