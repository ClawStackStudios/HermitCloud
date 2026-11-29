#!/bin/sh
set -eu

# Independent POSIX integer validation & remapping for PUID and PGID (Unraid / Linux friendly)
PUID_VAL="${PUID:-1000}"
PGID_VAL="${PGID:-1000}"

case "$PUID_VAL" in
  ''|*[!0-9]*)
    echo "[HermitCloud] Invalid PUID '$PUID_VAL', falling back to 1000"
    PUID_VAL=1000
    ;;
esac

case "$PGID_VAL" in
  ''|*[!0-9]*)
    echo "[HermitCloud] Invalid PGID '$PGID_VAL', falling back to 1000"
    PGID_VAL=1000
    ;;
esac

if [ "$(id -u)" = "0" ]; then
  CURRENT_GID="$(id -g node)"
  if [ "$PGID_VAL" != "$CURRENT_GID" ]; then
    delgroup node 2>/dev/null || true
    addgroup -g "$PGID_VAL" node 2>/dev/null || true
  fi

  CURRENT_UID="$(id -u node)"
  if [ "$PUID_VAL" != "$CURRENT_UID" ]; then
    sed -i "s/^node:x:${CURRENT_UID}:/node:x:${PUID_VAL}:/" /etc/passwd
  fi
  sed -i "s/^node:x:${PUID_VAL}:[0-9]*:/node:x:${PUID_VAL}:${PGID_VAL}:/" /etc/passwd

  DATA_PATH="${DATA_DIR:-/app/data}"
  mkdir -p "$DATA_PATH"
  chown -R "${PUID_VAL}:${PGID_VAL}" "$DATA_PATH"

  exec su-exec "${PUID_VAL}:${PGID_VAL}" "$@"
fi

exec "$@"
