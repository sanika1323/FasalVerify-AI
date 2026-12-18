#!/usr/bin/env sh
# Back up the FasalVerify AI PostgreSQL database from the docker compose stack.
# Usage: scripts/backup.sh [output-dir]      (default: ./backups)
set -eu
OUT="${1:-./backups}"
mkdir -p "$OUT"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
FILE="$OUT/fasalverify_$STAMP.dump"
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$FILE"
sha256sum "$FILE" > "$FILE.sha256"
echo "Backup written: $FILE"
echo "Store a copy off this server and test restores regularly."
