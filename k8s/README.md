# MYPE Cloud Manager en Kubernetes (k3s)

Ampliación del proyecto: la misma aplicación orquestada por Kubernetes en lugar de Docker Compose.

| Docker Compose | Kubernetes |
|---|---|
| servicio `db` + volumen `pgdata` | `StatefulSet` postgres + `PersistentVolumeClaim` |
| servicio `backend` | `Deployment` (2 réplicas, *rolling update*) + `Service` + `HorizontalPodAutoscaler` (2–5) |
| servicio `frontend` | `Deployment` (2 réplicas) + `Service` |
| Caddy (proxy de entrada) | `Ingress` con Traefik (incluido en k3s) |
| red interna `backnet` | `NetworkPolicy`: sólo la API llega a PostgreSQL |
| `.env` | `ConfigMap` + `Secret` |
| `healthcheck` | `readinessProbe` / `livenessProbe` |

## Dónde ejecutarlo
k3s necesita ~1 GB de RAM sólo para el clúster. Opciones:
- **Oracle Cloud Always Free** (2 OCPU / 12 GB ARM): ideal y gratis.
- AWS EC2 `t3.medium` (consume créditos: apágala al terminar).
- Tu PC con **Docker Desktop → Settings → Kubernetes → Enable** (usa `ingressClassName: nginx` o un port-forward).

## Pasos
```bash
# 1. Instalar k3s (Ubuntu)
curl -sfL https://get.k3s.io | sh -
sudo chmod 644 /etc/rancher/k3s/k3s.yaml && export KUBECONFIG=/etc/rancher/k3s/k3s.yaml

# 2. Namespace, script de la BD y secretos
kubectl apply -f k8s/namespace.yaml
kubectl -n mype create configmap mype-initdb --from-file=backend/db/init.sql
kubectl -n mype create secret generic mype-secret \
  --from-literal=DB_PASSWORD="$(openssl rand -hex 16)" \
  --from-literal=JWT_SECRET="$(openssl rand -hex 32)" \
  --from-literal=ADMIN_PASSWORD='CambiaEsto123'

# 3. Ajusta k8s/kustomization.yaml (TU_USUARIO) y el host de k8s/ingress.yaml, luego:
kubectl apply -k k8s
kubectl -n mype get pods,svc,ingress,hpa -w
```
Las imágenes vienen de GitHub Container Registry (las publica `.github/workflows/deploy.yml`). Si son privadas, crea un `imagePullSecret` o márcalas como públicas en GitHub → Packages.

## Demostraciones
```bash
kubectl -n mype get pods -o wide                        # réplicas repartidas
kubectl -n mype delete pod -l app=backend --wait=false  # autocuración: se recrean solos
kubectl -n mype scale deploy backend --replicas=4       # escalado manual
kubectl -n mype get hpa -w                              # escalado automático durante la prueba de carga (k6)
kubectl -n mype set image deploy/backend api=ghcr.io/TU_USUARIO/mype-backend:<sha>   # rolling update
kubectl -n mype rollout undo deploy/backend             # volver a la versión anterior
```

> Con varias réplicas de la API, las imágenes de productos deben guardarse en **S3** (`S3_BUCKET` en `configmap.yaml` y credenciales en el secreto), porque el disco de cada pod es independiente.
