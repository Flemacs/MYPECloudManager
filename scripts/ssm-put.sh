#!/usr/bin/env bash
# Guarda o actualiza un parámetro en AWS Systems Manager Parameter Store.
# Uso:
#   ./scripts/ssm-put.sh SMTP_HOST email-smtp.us-east-1.amazonaws.com
#   ./scripts/ssm-put.sh SMTP_PASS 'clave' --secure        (cifrado con KMS)
# Luego aplica los cambios con: ./scripts/deploy.sh
set -euo pipefail
[ -f /etc/mype.env ] && . /etc/mype.env
: "${SSM_PATH:?Define SSM_PATH (ej. /mype/prod)}"
[ $# -lt 2 ] && { echo "Uso: $0 CLAVE VALOR [--secure]"; exit 1; }

TYPE=String
[ "${3:-}" = "--secure" ] && TYPE=SecureString
aws ssm put-parameter --name "$SSM_PATH/$1" --value "$2" --type "$TYPE" --overwrite --region "${AWS_REGION:-us-east-1}" >/dev/null
echo "[ssm] $SSM_PATH/$1 guardado ($TYPE). Ejecuta ./scripts/deploy.sh para aplicarlo."
