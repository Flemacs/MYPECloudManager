#!/usr/bin/env bash
# Genera el archivo .env leyendo los parámetros de AWS Systems Manager Parameter Store.
# Los secretos (SecureString) se descifran con KMS; nunca se guardan en Git.
# Uso: SSM_PATH=/mype/prod AWS_REGION=us-east-1 ./scripts/load-ssm-env.sh
set -euo pipefail
[ -f /etc/mype.env ] && . /etc/mype.env
cd "${MYPE_DIR:-$(dirname "$0")/..}"

: "${SSM_PATH:?Define SSM_PATH (ej. /mype/prod)}"
REGION="${AWS_REGION:-us-east-1}"

TMP=$(mktemp)
aws ssm get-parameters-by-path --path "$SSM_PATH" --recursive --with-decryption --region "$REGION" \
  --query 'Parameters[*].[Name,Value]' --output text |
while IFS=$'\t' read -r name value; do
  key="${name##*/}"
  printf "%s='%s'\n" "$key" "$value"
done > "$TMP"

if [ ! -s "$TMP" ]; then
  echo "No se encontraron parámetros en $SSM_PATH" >&2
  rm -f "$TMP"; exit 1
fi
mv "$TMP" .env
chmod 600 .env
echo "[ssm] .env generado con $(wc -l < .env) parámetros desde $SSM_PATH"
