#!/usr/bin/env bash
# Restaura la base de datos desde un respaldo local o desde S3.
# Uso:
#   ./scripts/restore.sh backups/mype_20261121-020000.sql.gz      (archivo local)
#   ./scripts/restore.sh s3://mi-bucket/db/mype_20261121.sql.gz    (desde S3)
#   ./scripts/restore.sh latest                                    (último en S3)
set -euo pipefail

cd "$(dirname "$0")/.."
[ -f .env ] && set -a && . ./.env && set +a

SRC="${1:-}"
[ -z "$SRC" ] && { echo "Uso: $0 <archivo.sql.gz | s3://bucket/ruta | latest>"; exit 1; }

DB_USER="${POSTGRES_USER:-mype}"
DB_NAME="${POSTGRES_DB:-mype_db}"
EXTRA=()
[ -n "${S3_ENDPOINT:-}" ] && EXTRA+=(--endpoint-url "$S3_ENDPOINT")
mkdir -p backups

if [ "$SRC" = "latest" ]; then
  KEY=$(aws s3 ls "s3://${S3_BUCKET}/db/" "${EXTRA[@]}" | sort | tail -n1 | awk '{print $4}')
  [ -z "$KEY" ] && { echo "No hay respaldos en S3"; exit 1; }
  SRC="s3://${S3_BUCKET}/db/${KEY}"
fi

if [[ "$SRC" == s3://* ]]; then
  LOCAL="backups/$(basename "$SRC")"
  echo "Descargando $SRC ..."
  aws s3 cp "$SRC" "$LOCAL" "${EXTRA[@]}"
  SRC="$LOCAL"
fi

read -r -p "Esto REEMPLAZARÁ los datos actuales con $SRC. ¿Continuar? (s/N) " ok
[[ "$ok" =~ ^[sS]$ ]] || { echo "Cancelado."; exit 0; }

docker compose up -d db
until docker compose exec -T db pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; do sleep 2; done

echo "Deteniendo la API durante la restauración..."
docker compose stop backend
echo "Restaurando..."
gunzip -c "$SRC" | docker compose exec -T db psql -q -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$DB_NAME"
docker compose start backend
echo "Restauración completada."
