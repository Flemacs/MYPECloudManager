#!/usr/bin/env bash
# Despliegue/actualización de la aplicación en el servidor.
# - Si existe SSM_PATH: regenera .env desde Parameter Store.
# - Si GHCR_OWNER está definido: descarga las imágenes publicadas por GitHub Actions (IMAGE_TAG).
# - Si no: construye las imágenes en el servidor.
# Uso: ./scripts/deploy.sh [IMAGE_TAG]
set -euo pipefail
[ -f /etc/mype.env ] && . /etc/mype.env
cd "${MYPE_DIR:-$(dirname "$0")/..}"

[ -n "${SSM_PATH:-}" ] && ./scripts/load-ssm-env.sh
[ -f .env ] || { echo "Falta .env (cp .env.example .env o define SSM_PATH)"; exit 1; }
set -a; . ./.env; set +a

export IMAGE_TAG="${1:-${IMAGE_TAG:-latest}}"
mkdir -p backups

if [ -n "${GHCR_OWNER:-}" ]; then
  if [ -n "${GHCR_TOKEN:-}" ]; then
    echo "$GHCR_TOKEN" | docker login ghcr.io -u "$GHCR_OWNER" --password-stdin >/dev/null
  fi
  COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.prod.yml)
  echo "[deploy] imágenes ghcr.io/$GHCR_OWNER/mype-*:$IMAGE_TAG"
  "${COMPOSE[@]}" pull backend frontend
  "${COMPOSE[@]}" up -d --no-build --remove-orphans
else
  COMPOSE=(docker compose)
  echo "[deploy] construyendo imágenes en el servidor"
  "${COMPOSE[@]}" up -d --build --remove-orphans
fi

echo -n "[deploy] esperando a la API"
for i in $(seq 1 40); do
  if "${COMPOSE[@]}" exec -T backend wget -qO- http://localhost:4000/api/health 2>/dev/null | grep -q '"status":"ok"'; then
    echo " ✓ saludable"; docker image prune -f >/dev/null; exit 0
  fi
  echo -n "."; sleep 3
done
echo " ✗ la API no respondió"; "${COMPOSE[@]}" logs --tail 50 backend; exit 1
