#!/usr/bin/env bash
# Put back a backup made by backup.sh. This replaces everything entered since that backup.
#   ./restore.sh backups/dune-20270115-1930.dump backups/signins-20270115-1930.db
set -euo pipefail
cd "$(dirname "$0")"
[ $# -eq 2 ] && [ -s "$1" ] && [ -s "$2" ] || { echo "Usage: $0 <dune-*.dump> <signins-*.db>" >&2; exit 1; }
read -r -p "This replaces all current data with the backup. Type RESTORE to go on: " ok
[ "$ok" = "RESTORE" ] || { echo "Stopped. Nothing changed."; exit 1; }
docker compose stop app dune
docker compose exec -T db pg_restore -U postgres -d dune --clean --if-exists < "$1"
docker compose run --rm -T --no-deps -v "$(pwd)/$2:/restore.db:ro" app sh -c "cp /restore.db /data/dune_edu.db"
docker compose start dune app
echo "Restored from $1 and $2"
