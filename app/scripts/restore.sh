#!/usr/bin/env sh
# Restore a FasalVerify AI backup into the docker compose database.
# Usage: scripts/restore.sh backups/fasalverify_<stamp>.dump
# WARNING: replaces the current database contents. Stop the app first:
#   docker compose stop app
set -eu
FILE="${1:?Usage: scripts/restore.sh <dump-file>}"
if [ -f "$FILE.sha256" ]; then sha256sum -c "$FILE.sha256"; fi
printf "This will overwrite the current database. Type RESTORE to continue: "
read -r ANSWER
[ "$ANSWER" = "RESTORE" ] || { echo "Cancelled."; exit 1; }
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < "$FILE"
echo "Restore complete. Start the app with: docker compose start app"
