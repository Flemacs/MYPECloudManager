#!/usr/bin/env bash
# Prepara un servidor Ubuntu 22.04/24.04 (AWS EC2 u Oracle Cloud) para ejecutar el sistema.
# Uso (en el servidor):  sudo bash scripts/setup-server.sh
set -euo pipefail

echo "==> Actualizando paquetes"
apt-get update -y
apt-get install -y ca-certificates curl unzip git

echo "==> Instalando Docker Engine + Docker Compose plugin"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh
fi
TARGET_USER="${SUDO_USER:-ubuntu}"
usermod -aG docker "$TARGET_USER" || true
systemctl enable --now docker

echo "==> Creando swap de 2 GB (necesario en instancias de 1 GB de RAM)"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "==> Instalando AWS CLI v2 (respaldos a S3)"
if ! command -v aws >/dev/null; then
  ARCH=$(uname -m)   # x86_64 (EC2 t3) o aarch64 (Oracle Ampere / EC2 t4g)
  curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-${ARCH}.zip" -o /tmp/awscliv2.zip
  unzip -q /tmp/awscliv2.zip -d /tmp && /tmp/aws/install && rm -rf /tmp/aws /tmp/awscliv2.zip
fi

# Oracle Cloud trae reglas iptables que bloquean 80/443 aunque la Security List los permita
if [ -f /etc/iptables/rules.v4 ] && grep -q "REJECT" /etc/iptables/rules.v4; then
  echo "==> Abriendo puertos 80/443 en iptables (Oracle Cloud)"
  iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
  iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
  netfilter-persistent save || true
fi

echo
echo "Listo. Cierra la sesión SSH y vuelve a entrar para usar docker sin sudo."
echo "Luego:  cp .env.example .env && nano .env && docker compose up -d --build"
