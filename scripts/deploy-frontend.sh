#!/usr/bin/env bash
# Deploy frontend sans coupure : build dans .output-next pendant que PM2 sert .output,
# puis échange des dossiers + restart (quelques secondes), rollback si le site ne répond pas.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FRONTEND="$ROOT/frontend"
LOCK="$FRONTEND/.deploy-frontend.lock"
URL="http://127.0.0.1:3000"

# Node version from .nvmrc, whatever the calling shell's PATH.
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [ -s "$NVM_DIR/nvm.sh" ]; then
  set +u
  \. "$NVM_DIR/nvm.sh"
  nvm use --silent "$(cat "$ROOT/.nvmrc")"
  set -u
fi

SWAPPED=0
cleanup() {
  local code=$?
  rm -f "$LOCK"
  # Échec après l'échange : le site ne doit pas rester down si l'ancien build existe.
  if [[ $code -ne 0 && $SWAPPED -eq 1 && -f "$FRONTEND/.output-prev/server/index.mjs" ]]; then
    echo "[deploy-frontend] Failed (exit $code): rolling back to the previous build." >&2
    cd "$FRONTEND"
    rm -rf .output
    mv .output-prev .output
    pm2 restart lelanation-frontend >/dev/null 2>&1 || true
  fi
  rm -rf "$FRONTEND/.output-next" "$FRONTEND/.nuxt-next"
}
trap cleanup EXIT

wait_healthy() {
  for _ in $(seq 1 60); do
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 "$URL/" || true)"
    if [[ "$code" == "200" ]]; then
      return 0
    fi
    sleep 1
  done
  return 1
}

touch "$LOCK"

echo "[deploy-frontend] Building Nuxt into .output-next (live site keeps serving)…"
FRONTEND_OUTPUT_DIR=.output-next bash "$ROOT/scripts/build-frontend.sh"

echo "[deploy-frontend] Swapping build…"
cd "$FRONTEND"
rm -rf .output-prev
if [[ -d .output ]]; then
  mv .output .output-prev
fi
mv .output-next .output
SWAPPED=1

echo "[deploy-frontend] Restarting PM2 app..."
if pm2 describe lelanation-frontend >/dev/null 2>&1; then
  pm2 restart lelanation-frontend --update-env
else
  pm2 start "$ROOT/ecosystem.config.js" --only lelanation-frontend
fi

if ! wait_healthy; then
  echo "[deploy-frontend] New build does not answer 200 on $URL/." >&2
  exit 1
fi
SWAPPED=0

# Warm SSR (routes, chunks, caches) so the first visitor does not pay the cold start.
echo "[deploy-frontend] Warming pages…"
for path in / /en /statistics /builds /champions /matchups /videos /theorycraft; do
  curl -s -o /dev/null --max-time 60 -w "  %{http_code} %{time_total}s $path\n" "$URL$path" || true
done

echo "[deploy-frontend] Done. Previous build kept in frontend/.output-prev for manual rollback."
