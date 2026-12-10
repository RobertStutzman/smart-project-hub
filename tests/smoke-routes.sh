#!/usr/bin/env bash
set -euo pipefail
base=${1:-http://127.0.0.1:4179}
out=$(mktemp)
trap 'rm -f "$out"' EXIT
for path in / /host /join /play /audience /custom /custom/order /login /legal/terms /legal/privacy /legal/contact /results/00000000-0000-0000-0000-000000000001; do
  code=$(curl --silent --show-error --max-time 30 --output "$out" --write-out '%{http_code}' "$base$path")
  printf '%s %s\n' "$code" "$path"
  test "$code" = 200
  grep -aq '<title>' "$out"
done
code=$(curl --silent --show-error --max-time 30 --output "$out" --write-out '%{http_code}' "$base/h")
printf '%s /h\n' "$code"
[[ "$code" = 302 || "$code" = 307 || "$code" = 308 ]]
