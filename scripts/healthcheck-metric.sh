#!/usr/bin/env bash
# Publica la métrica personalizada AppHealthy (1 = API sana, 0 = caída) en CloudWatch.
# Se ejecuta cada minuto por cron; la alarma "app-caida" avisa por correo si falla 3 minutos.
set -uo pipefail
[ -f /etc/mype.env ] && . /etc/mype.env
cd "${MYPE_DIR:-$(dirname "$0")/..}" || exit 1

T=$(curl -s -m 2 -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 300")
ID=$(curl -s -m 2 -H "X-aws-ec2-metadata-token: $T" http://169.254.169.254/latest/meta-data/instance-id)
[ -z "$ID" ] && exit 0  # no es una EC2

V=0
if docker compose exec -T backend wget -qO- -T 5 http://localhost:4000/api/health 2>/dev/null | grep -q '"status":"ok"'; then V=1; fi

aws cloudwatch put-metric-data --region "${AWS_REGION:-us-east-1}" --namespace MYPECloudManager \
  --metric-name AppHealthy --dimensions "InstanceId=$ID" --value "$V" --unit Count
