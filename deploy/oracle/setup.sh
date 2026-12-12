#!/usr/bin/env bash
# QUIZPOP one-shot server setup for Ubuntu 22.04/24.04 (Oracle Cloud Always Free).
# Run from the project root on the fresh VM:
#   sudo bash deploy/oracle/setup.sh
#
# What it does:
#   1. Installs Node.js 22 and Caddy.
#   2. Installs production server dependencies (client/dist is prebuilt).
#   3. Creates a systemd service that keeps the game alive 24/7.
#   4. Serves it over real HTTPS on <public-ip-with-dashes>.sslip.io.
#   5. Opens local ports 80/443 (the Oracle security list is a separate step).
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PORT="${PORT:-3001}"
SERVICE="quizpop"
NODE_MAJOR="22"

log()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
fail() { printf '\n\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || fail "Run with sudo: sudo bash deploy/oracle/setup.sh"
[ -f "$APP_DIR/server/index.js" ] || fail "server/index.js not found under $APP_DIR"

log "Installing system packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates gnupg apt-transport-https debian-keyring debian-archive-keyring

if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -lt 20 ]; then
  log "Installing Node.js $NODE_MAJOR"
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
fi

log "Installing Caddy"
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

IP="$(curl -4fsS https://api.ipify.org || true)"
[ -n "$IP" ] || fail "Could not detect the public IP (need outbound internet)."
HOST="$(echo "$IP" | tr '.' '-').sslip.io"
URL="https://$HOST"
log "Public URL will be $URL"

log "Installing server dependencies"
cd "$APP_DIR"
npm --prefix server ci --omit=dev

if [ ! -f "$APP_DIR/client/dist/index.html" ]; then
  log "Prebuilt client missing, building now"
  npm --prefix client ci
  npm --prefix client run build
fi

# Big static assets are fetched on the server (fast datacenter) instead of
# being uploaded from a home connection. Filenames match the app's paths.
WASM_DIR="$APP_DIR/client/dist/mediapipe/wasm"
if [ ! -s "$WASM_DIR/vision_wasm_internal.wasm" ]; then
  log "Fetching the MediaPipe runtime"
  TMP_DIR="$(mktemp -d)"
  MP_VERSION="$(node -e "const l=require(process.argv[1]); const p=l.packages['node_modules/@mediapipe/tasks-vision']; process.stdout.write(p && p.version || '1.3.0')" "$APP_DIR/client/package-lock.json")"
  (cd "$TMP_DIR" && npm pack "@mediapipe/tasks-vision@$MP_VERSION" --silent >/dev/null)
  tar -xzf "$TMP_DIR"/mediapipe-tasks-vision-*.tgz -C "$TMP_DIR"
  mkdir -p "$WASM_DIR"
  cp "$TMP_DIR"/package/wasm/vision_wasm_internal.js "$WASM_DIR"/
  cp "$TMP_DIR"/package/wasm/vision_wasm_internal.wasm "$WASM_DIR"/
  cp "$TMP_DIR"/package/wasm/vision_wasm_module_internal.js "$WASM_DIR"/
  cp "$TMP_DIR"/package/wasm/vision_wasm_module_internal.wasm "$WASM_DIR"/
  rm -rf "$TMP_DIR"
fi

MODEL_FILE="$APP_DIR/client/dist/assets/models/face_landmarker.task"
if [ ! -s "$MODEL_FILE" ]; then
  log "Fetching the face landmarker model"
  mkdir -p "$(dirname "$MODEL_FILE")"
  curl -fL --retry 3 -o "$MODEL_FILE" \
    "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
fi

log "Preparing service account"
if ! id -u quizpop >/dev/null 2>&1; then
  useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin quizpop
fi
chown -R quizpop:quizpop "$APP_DIR"

log "Creating the systemd service"
cat > "/etc/systemd/system/$SERVICE.service" <<EOF
[Unit]
Description=QUIZPOP live quiz server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=quizpop
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
Environment=PORT=$PORT
Environment=PUBLIC_URL=$URL
ExecStart=$(command -v node) server/index.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null
systemctl restart "$SERVICE"

log "Configuring Caddy reverse proxy with automatic HTTPS"
cat > /etc/caddy/Caddyfile <<EOF
$HOST {
	encode zstd gzip
	reverse_proxy 127.0.0.1:$PORT
}
EOF
systemctl enable caddy >/dev/null
systemctl restart caddy

log "Opening local firewall ports 80 and 443"
for dport in 80 443; do
  iptables -C INPUT -p tcp --dport "$dport" -j ACCEPT 2>/dev/null || \
    iptables -I INPUT 1 -p tcp --dport "$dport" -j ACCEPT
done
if command -v netfilter-persistent >/dev/null 2>&1; then
  netfilter-persistent save >/dev/null 2>&1 || true
else
  mkdir -p /etc/iptables
  iptables-save > /etc/iptables/rules.v4
fi

log "Waiting for the app on 127.0.0.1:$PORT"
READY=0
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then READY=1; break; fi
  sleep 1
done
[ "$READY" -eq 1 ] || fail "The app did not start. Inspect: journalctl -u $SERVICE -n 80 --no-pager"

log "Waiting for the HTTPS certificate (up to 90 seconds)"
OK=0
for _ in $(seq 1 30); do
  if curl -fsS "$URL/api/health" >/dev/null 2>&1; then OK=1; break; fi
  sleep 3
done

echo
if [ "$OK" -eq 1 ]; then
  echo "QUIZPOP is live and verified: $URL"
  curl -fsS "$URL/api/health"
  echo
  echo "QUIZPOP_URL=$URL"
else
  echo "The app is running, but HTTPS is not ready yet."
  echo "Open TCP 80 and 443 in the Oracle VCN security list, then run:"
  echo "  sudo systemctl restart caddy"
  echo "  sleep 15 && curl -I $URL"
  echo
  echo "The app itself is up on http://127.0.0.1:$PORT/api/health"
fi
