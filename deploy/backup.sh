#!/usr/bin/env bash
# Back up Dune Edu: the engine database (marks, attendance, students) and the app's sign-ins.
# Run from anywhere; files go to deploy/backups/. Keeps 30 days. Schedule it daily, e.g. with cron:
#   30 19 * * *  /path/to/dune_edu/deploy/backup.sh >> /path/to/dune_edu/deploy/backups/backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups
stamp=$(date +%Y%m%d-%H%M)
docker compose exec -T db pg_dump -U postgres -d dune --format=custom > "backups/dune-$stamp.dump"
docker compose exec -T app python -c "
import sqlite3, sys, tempfile, os
src = sqlite3.connect('/data/dune_edu.db'); tmp = tempfile.mktemp(suffix='.db'); dst = sqlite3.connect(tmp)
src.backup(dst); dst.close(); sys.stdout.buffer.write(open(tmp, 'rb').read()); os.remove(tmp)
" > "backups/signins-$stamp.db"
for f in "backups/dune-$stamp.dump" "backups/signins-$stamp.db"; do
  [ -s "$f" ] || { echo "Backup failed: $f is empty" >&2; exit 1; }
done
find ./backups -maxdepth 1 -type f \( -name 'dune-*.dump' -o -name 'signins-*.db' \) -mtime +30 -delete
echo "Backed up to backups/dune-$stamp.dump and backups/signins-$stamp.db"
