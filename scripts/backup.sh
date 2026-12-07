#!/usr/bin/env bash
# Respaldo de PostgreSQL -> archivo .sql.gz local -> Amazon S3 (u Object Storage compatible S3)
# Uso:   ./scripts/backup.sh
# Cron:  0 2 * * * cd /home/ubuntu/mype-cloud-manager && ./scripts/backup.sh >> backups/backup.log 2>&1
set -euo pipefail

cd "$(dirname "$0")/.."
[ -f .env ] && set -a && . ./.env && set +a

DB_USER="${POSTGRES_USER:-mype}"
DB_NAME="${POSTGRES_DB:-mype_db}"
RETENTION="${BACKUP_RETENTION_DAYS:-7}"
STAMP="$(date +%Y%m%d-%H%M%S)"
FILE="backups/mype_${STAMP}.sql.gz"
mkdir -p backups

echo "[$(date -Is)] Generando respaldo ${FILE}..."
docker compose exec -T db pg_dump -U "$DB_USER" -d "$DB_NAME" --clean --if-exists --no-owner | gzip > "$FILE"
echo "[$(date -Is)] Tamaño: $(du -h "$FILE" | cut -f1)"

if [ -n "${S3_BUCKET:-}" ]; then
  EXTRA=()
  [ -n "${S3_ENDPOINT:-}" ] && EXTRA+=(--endpoint-url "$S3_ENDPOINT")
  aws s3 cp "$FILE" "s3://${S3_BUCKET}/db/$(basename "$FILE")" --region "${AWS_REGION:-us-east-1}" "${EXTRA[@]}"
  echo "[$(date -Is)] Subido a s3://${S3_BUCKET}/db/$(basename "$FILE")"
else
  echo "[$(date -Is)] S3_BUCKET no definido: respaldo sólo local."
fi

# Limpieza de respaldos locales antiguos (en S3 usar una regla de ciclo de vida)
find backups -name 'mype_*.sql.gz' -mtime +"$RETENTION" -delete
echo "[$(date -Is)] Respaldo completado."
