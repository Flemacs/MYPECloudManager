# ☁️ MYPE Cloud Manager v3

Sistema de gestión comercial (ventas, caja, fiados, inventario, compras y reportes) para una MYPE, desplegado en la nube con **Docker**, **Terraform**, **GitHub Actions** y, como ampliación, **Kubernetes**.

| Capa | Tecnología |
|---|---|
| Proxy / HTTPS | Caddy 2 (certificado Let's Encrypt automático) |
| Frontend | React 18 + Vite, PWA con modo sin conexión, servido por Nginx |
| Backend | Node.js 20 + Express (API REST, JWT, roles, límite de intentos, auditoría) |
| Base de datos | PostgreSQL 16 (volumen persistente, red interna aislada) |
| Archivos y respaldos | Amazon S3 (`media/` imágenes, `db/` respaldos) |
| Secretos | AWS Systems Manager Parameter Store (SecureString / KMS) |
| Infraestructura | **Terraform**: VPC, EC2, S3, IAM, SSM, CloudWatch, SNS, presupuesto |
| CI/CD | **GitHub Actions**: pruebas → imágenes multi-arquitectura en GHCR → despliegue por SSM con OIDC |
| Monitoreo | Dashboard y alarmas de CloudWatch, métrica de salud propia, health check externo |
| Orquestación (ampliación) | **Kubernetes / k3s**: Deployments, StatefulSet, HPA, Ingress, NetworkPolicy |
| Integraciones | SMTP/Amazon SES, Nubefact (SUNAT), Decolecta (DNI/RUC) |

## Estructura

```
mype-cloud-manager/
├── docker-compose.yml           # 4 servicios, 2 redes, 4 volúmenes
├── docker-compose.prod.yml      # usa imágenes publicadas por CI (GHCR)
├── .env.example
├── backend/                     # API + Dockerfile + db/init.sql + tests/ (Jest)
├── frontend/                    # React + Nginx (Dockerfile multi-etapa)
├── infra/
│   ├── terraform/               # ⭐ toda la infraestructura AWS como código
│   ├── Caddyfile, cloudwatch-agent.json, docker-compose.cloudwatch.yml, iam-policy-ec2.json
├── .github/workflows/           # ⭐ ci.yml, deploy.yml, healthcheck.yml
├── k8s/                         # ⭐ manifiestos de Kubernetes (k3s)
├── scripts/
│   ├── deploy.sh                # despliegue (SSM → .env → imágenes → health)
│   ├── load-ssm-env.sh / ssm-put.sh   # secretos en Parameter Store
│   ├── healthcheck-metric.sh    # métrica AppHealthy → CloudWatch
│   ├── backup.sh / restore.sh   # respaldo y recuperación (S3)
│   ├── setup-server.sh          # preparación manual de un servidor
│   └── loadtest.js              # prueba de carga (k6)
└── docs/                        # arquitectura, instalación
```

## Funcionalidades

| Módulo | Qué hace |
|---|---|
| **Punto de venta** | Fotos y categorías, **lector de código de barras** (USB o cámara), **presentaciones** (unidad, paquete, caja), **venta a granel** (kg/litros con decimales), **promociones automáticas**, descuento manual con tope por rol, IGV, pago en efectivo (vuelto), Yape, Plin, tarjeta o **fiado**, ticket / boleta / factura, **guardar como cotización** |
| **Sin conexión** | Si se cae Internet se sigue vendiendo: las ventas se guardan en el equipo y se **sincronizan solas** al volver (sin duplicados) |
| **Caja** | Apertura, totales por método, cobros de fiados, **cierre con arqueo** (faltante/sobrante), historial |
| **Fiados** | Límite de crédito por cliente, **cuentas por cobrar**, abonos parciales, estado de cuenta, recordatorio por WhatsApp |
| **Ventas** | Historial, **ticket 80 mm**, WhatsApp, anulación con **nota de crédito electrónica**, reenvío a SUNAT |
| **Cotizaciones** | Proformas con **PDF** (logo y colores del negocio), vigencia, envío por WhatsApp, **conversión en venta** |
| **Promociones** | % de descuento o **N x M** (3x2) por producto o categoría, con fechas de vigencia |
| **Productos** | Fotos en **S3**, código de barras, unidad/granel, presentaciones con su propio código, margen |
| **Inventario** | Stock por sucursal, entradas/salidas, traslados, kardex, **lotes y vencimientos** (FEFO), alertas por correo |
| **Compras** | Proveedores, órdenes de compra con lote y vencimiento; al recibir se carga stock y costo |
| **Clientes** | Autocompletar por DNI/RUC, historial, favoritos, niveles de fidelidad, límite de fiado |
| **Dashboard y reportes** | Ventas, **utilidad y margen**, por cobrar, por vencer, métodos de pago, sucursales; **Excel** |
| **Seguridad** | JWT, roles, **bloqueo tras 5 intentos fallidos**, **auditoría** (login, anulaciones, cambios de precio, caja, descuentos…) |
| **Experiencia** | PWA instalable, modo oscuro, responsive, multisucursal |

> **Comprobantes:** sin credenciales de Nubefact, boletas, facturas y notas de crédito se numeran en *modo demostración* (no se envían a SUNAT).

### Actualizar desde la v1 o v2
El esquema de base de datos cambió. Si ya levantaste una versión anterior:
```bash
docker compose down -v      # ⚠️ borra los datos de prueba anteriores
docker compose up -d --build
```

## Despliegue automatizado (recomendado para la sustentación)

```
 git push ──► GitHub Actions ──► pruebas (Jest + PostgreSQL) ──► imágenes amd64/arm64 ──► GHCR
                                                                                     │
 terraform apply ──► VPC + EC2 + S3 + IAM + SSM + CloudWatch            OIDC + SSM SendCommand
                          │                                                          ▼
                          └──────────────► EC2: scripts/deploy.sh ◄─── secretos de Parameter Store
```
1. **Infraestructura:** `infra/terraform/README.md` → `terraform apply` crea todo y despliega la app.
2. **CI/CD:** sube el proyecto a GitHub, configura en el repositorio el secreto `AWS_DEPLOY_ROLE_ARN` y las variables `AWS_REGION`, `EC2_INSTANCE_ID`, `APP_URL` (salidas de Terraform). Cada `git push` a `main` prueba, publica y despliega. Marca los paquetes `mype-backend` y `mype-frontend` como públicos en GitHub → *Packages* (o guarda un `GHCR_TOKEN` con `scripts/ssm-put.sh`).
3. **Kubernetes (ampliación):** `k8s/README.md`.

## Pruebas automáticas
22 pruebas de integración de la API (Jest + Supertest) contra PostgreSQL real: autenticación y bloqueo por fuerza bruta, permisos, caja, ventas, presentaciones, granel, promociones, tope de descuento, fiados y abonos, boleta y nota de crédito, ventas sin conexión (idempotencia), compras con lotes y FEFO, cotización con PDF, cierre de caja, dashboard, Excel y auditoría.
```bash
# Requiere Node.js 20 en tu PC; usa una base PostgreSQL desechable
docker run -d --name pgtest -e POSTGRES_USER=mype -e POSTGRES_PASSWORD=mype -e POSTGRES_DB=mype_test -p 5433:5432 postgres:16-alpine
cd backend && npm install
DB_HOST=localhost DB_PORT=5433 DB_USER=mype DB_PASSWORD=mype DB_NAME=mype_test npm test
docker rm -f pgtest
```
En GitHub se ejecutan solas en cada push (`.github/workflows/ci.yml`).

---

## 1. Ejecutar en tu PC (local)

Requisitos: Docker Desktop.

```bash
cp .env.example .env
docker compose up -d --build
```

Abre **http://localhost** → usuario `admin@mype.pe` / contraseña `Admin123!` (cámbiala en `.env` antes de la primera ejecución).

Comandos útiles:

```bash
docker compose ps              # estado y health de los contenedores
docker compose logs -f backend # logs de la API
docker stats                   # CPU/memoria por contenedor
docker compose down            # detener (los datos se conservan en el volumen)
docker compose down -v         # detener y BORRAR datos
```

---

## 2. Opciones de nube gratuita

> Para desplegar a mano (sin Terraform) sigue estas secciones; con Terraform ve a **Despliegue automatizado**.


| | **AWS (Free plan)** | **Oracle Cloud (Always Free)** |
|---|---|---|
| Costo | Créditos de bienvenida para cuentas nuevas (USD 100 + hasta 100 por actividades) | Gratis sin fecha de vencimiento |
| Duración | Máx. 6 meses o hasta agotar créditos | Indefinida |
| VM recomendada | `t3.micro` o `t3.small` (Ubuntu 24.04) | `VM.Standard.A1.Flex` ARM, 2 OCPU / 12 GB (Ubuntu 24.04) |
| Almacenamiento | Amazon S3 | Object Storage (compatible S3) |
| Encaja con el sílabo | ✅ EC2, VPC, S3, CloudWatch, IAM (lo que pide el proyecto) | Alternativa si no puedes usar AWS |

**Recomendación:** usa **AWS** porque tu proyecto se basa en EC2/VPC/S3/CloudWatch. Ambas piden tarjeta para verificar identidad. En AWS crea un **AWS Budget** con alerta (ej. USD 5) y **detén la instancia** cuando no hagas demos. Evita NAT Gateway, Load Balancer y Elastic IP sin asociar: consumen créditos.

Todas las imágenes Docker usadas son multi-arquitectura (x86 y ARM), así que el mismo `docker-compose.yml` funciona en ambas nubes.

---

## 3. Despliegue en AWS (EC2 + VPC + S3 + CloudWatch)

### 3.1 Red (VPC) y seguridad

1. **VPC:** puedes usar la VPC por defecto o crear `mype-vpc` (10.0.0.0/16) con una subred pública `10.0.1.0/24`, Internet Gateway y tabla de rutas `0.0.0.0/0 → IGW`.
2. **Security Group `mype-sg`** (reglas de entrada):
   | Puerto | Origen | Uso |
   |---|---|---|
   | 22 (SSH) | **Tu IP**/32 | Administración |
   | 80 (HTTP) | 0.0.0.0/0 | Redirección a HTTPS / validación de certificado |
   | 443 (HTTPS) | 0.0.0.0/0 | Aplicación |

   PostgreSQL (5432) **no** se abre: sólo vive en la red interna de Docker.

### 3.2 Bucket S3 y rol IAM

1. S3 → *Create bucket* → `mype-backups-<tunombre>` (bloqueo de acceso público activado, cifrado SSE-S3 por defecto).
2. *Management → Lifecycle rule*: eliminar objetos de `db/` después de 30 días.
3. IAM → *Policies → Create* → pega `infra/iam-policy-ec2.json` (reemplaza `NOMBRE-DE-TU-BUCKET`).
4. IAM → *Roles → Create role* → *EC2* → adjunta tu política + `CloudWatchAgentServerPolicy` → nombre `mype-ec2-role`.

> Con el rol IAM la instancia obtiene credenciales temporales: **no** guardes access keys en el servidor.

### 3.3 Instancia EC2

1. EC2 → *Launch instance*: Ubuntu Server 24.04 LTS, `t3.micro` (o `t3.small` si tienes créditos), disco gp3 20 GB, par de llaves `.pem`, subred pública, IP pública automática, Security Group `mype-sg`, *IAM instance profile* `mype-ec2-role`.
2. Conéctate:
   ```bash
   chmod 400 mi-llave.pem
   ssh -i mi-llave.pem ubuntu@IP_PUBLICA
   ```
3. Sube el proyecto (desde tu PC) e instala dependencias:
   ```bash
   scp -i mi-llave.pem mype-cloud-manager.zip ubuntu@IP_PUBLICA:~
   # en el servidor:
   sudo apt-get install -y unzip && unzip mype-cloud-manager.zip && cd mype-cloud-manager
   sudo bash scripts/setup-server.sh
   exit   # vuelve a entrar por SSH para usar docker sin sudo
   ```
4. Configura y levanta:
   ```bash
   cd mype-cloud-manager
   cp .env.example .env
   nano .env   # cambia contraseñas, JWT_SECRET (openssl rand -hex 32), S3_BUCKET
   docker compose up -d --build
   docker compose ps
   ```
   Abre `http://IP_PUBLICA`.

### 3.4 HTTPS gratis

Necesitas un nombre de dominio que apunte a tu IP. Dos opciones gratuitas:

- **sslip.io** (sin registro): si tu IP es `3.90.12.45`, usa `3-90-12-45.sslip.io`.
- **DuckDNS** (duckdns.org): crea `mitienda.duckdns.org` y apúntalo a tu IP.

En `.env`: `SITE_ADDRESS=3-90-12-45.sslip.io` y luego `docker compose up -d`. Caddy obtiene el certificado automáticamente → `https://3-90-12-45.sslip.io`.

> Si detienes la instancia, la IP pública cambia: actualiza `SITE_ADDRESS`/DuckDNS. Una Elastic IP lo evita, pero consume créditos.

### 3.5 Respaldos a S3

```bash
./scripts/backup.sh                       # respaldo manual → backups/ y S3
aws s3 ls s3://mype-backups-<tunombre>/db/
crontab -e                                 # respaldo diario a las 2:00
0 2 * * * cd /home/ubuntu/mype-cloud-manager && ./scripts/backup.sh >> backups/backup.log 2>&1
```

Restaurar:
```bash
./scripts/restore.sh latest               # último respaldo de S3
./scripts/restore.sh backups/mype_XXXX.sql.gz
```

### 3.6 CloudWatch

**Métricas de CPU, red y disco** aparecen solas en EC2 → *Monitoring*. Para **memoria y disco usado** instala el agente:

```bash
wget https://amazoncloudwatch-agent.s3.amazonaws.com/ubuntu/$(dpkg --print-architecture)/latest/amazon-cloudwatch-agent.deb
sudo dpkg -i amazon-cloudwatch-agent.deb
sudo /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 \
  -c file:/home/ubuntu/mype-cloud-manager/infra/cloudwatch-agent.json -s
```

**Logs de los contenedores** a CloudWatch Logs (grupo `/mype/containers`):
```bash
docker compose -f docker-compose.yml -f infra/docker-compose.cloudwatch.yml up -d
```

**Alarma:** CloudWatch → *Alarms → Create* → métrica `CPUUtilization` de la instancia > 70 % durante 5 min → notificación SNS a tu correo. Repite con `mem_used_percent` (namespace `MYPECloudManager`).

---

## 4. Despliegue en Oracle Cloud (Always Free)

1. Crea cuenta en cloud.oracle.com/free.
2. *Networking → Virtual Cloud Networks → Start VCN Wizard* (“VCN with Internet Connectivity”).
3. En la *Security List* de la subred pública añade reglas de entrada TCP **80** y **443** desde `0.0.0.0/0` (22 ya existe; restríngelo a tu IP).
4. *Compute → Instances → Create*: imagen **Ubuntu 24.04**, shape **VM.Standard.A1.Flex** con **2 OCPU / 12 GB** (no superes el límite gratuito), sube tu llave SSH pública.
   - Si sale *Out of capacity*, prueba otro *Availability Domain* o más tarde.
5. Conéctate (`ssh ubuntu@IP`) y sigue los mismos pasos 3.3‑4 y 3.4. El script `setup-server.sh` abre también los puertos en iptables (Oracle los bloquea por defecto).
6. **Respaldos en Object Storage:** crea un bucket, genera una *Customer Secret Key* (Perfil → *Customer secret keys*) y configura:
   ```bash
   aws configure   # Access key / Secret de la Customer Secret Key, región ej. sa-saopaulo-1
   ```
   En `.env`: `S3_BUCKET=<bucket>`, `S3_ENDPOINT=https://<namespace>.compat.objectstorage.<region>.oraclecloud.com`, `AWS_REGION=<region>`.
7. Monitoreo: *Compute → Instance → Metrics* (CPU, memoria, red) y alarmas en *Observability → Alarm Definitions*.

---

## 5. Integraciones cloud (opcionales)

Todas se activan con variables en `.env` y se reflejan en **Configuración → Integraciones en la nube**. Sin ellas el sistema funciona igual.

### 5.1 Imágenes de productos en Amazon S3
1. Usa el mismo bucket de respaldos (`S3_BUCKET`). Las imágenes van a `media/`, los respaldos a `db/`. El bucket **sigue siendo privado**: la API sirve las imágenes en `/api/media/...`.
2. La política `infra/iam-policy-ec2.json` ya incluye permisos para `media/*`.
3. **Importante en EC2:** para que un *contenedor* use el rol IAM de la instancia, sube el límite de saltos del servicio de metadatos (IMDSv2) a 2:
   ```bash
   aws ec2 modify-instance-metadata-options --instance-id i-XXXXXXXX \
     --http-tokens required --http-put-response-hop-limit 2
   ```
   (o en la consola: *Instance → Actions → Instance settings → Modify instance metadata options → Hop limit = 2*).
4. `docker compose up -d` y verifica en `https://TU_DOMINIO/api/health` → `"storage": "s3://..."`.

### 5.2 Alertas de stock por correo (Amazon SES o Gmail)
- **Amazon SES:** verifica tu correo en SES → *SMTP settings → Create SMTP credentials*. En `.env`: `SMTP_HOST=email-smtp.us-east-1.amazonaws.com`, `SMTP_USER`/`SMTP_PASS` (credenciales SMTP), `SMTP_FROM=tu@correo.com`. En modo *sandbox* sólo envía a correos verificados (suficiente para la demo).
- **Gmail:** `SMTP_HOST=smtp.gmail.com`, `SMTP_USER=tu@gmail.com`, `SMTP_PASS=` contraseña de aplicación (requiere verificación en 2 pasos).
- En **Configuración** pon el *correo para alertas* y pulsa **Probar**. Se envía un correo automáticamente cuando un producto **cruza** su stock mínimo, y bajo demanda desde Inventario.

### 5.3 Facturación electrónica SUNAT (Nubefact)
1. Crea una cuenta **DEMO** gratuita en nubefact.com → menú **API (Integración)** → copia la **RUTA** y el **TOKEN**.
2. `.env`: `NUBEFACT_URL=<ruta>` y `NUBEFACT_TOKEN=<token>`; reinicia (`docker compose up -d`).
3. En **Configuración → Series** usa las series de prueba que te asigne Nubefact.
4. Al vender con *Boleta* o *Factura* el comprobante se envía y se guarda el estado y el enlace al PDF. Si falla, se puede **reenviar** desde el detalle de la venta.

> El formato JSON está en `backend/src/lib/sunat.js`. **Pruébalo primero con la cuenta demo**: no se ha validado contra Nubefact desde este proyecto. Producción real requiere RUC, certificado digital y alta como emisor electrónico.

### 5.4 Autocompletar DNI / RUC
Regístrate en decolecta.com, genera un token y ponlo en `DOCS_API_TOKEN`. El botón **🔍 Buscar** en clientes y proveedores completa el nombre/razón social y la dirección. Para otro proveedor ajusta `DOCS_API_URL_DNI` / `DOCS_API_URL_RUC` (ver `backend/src/routes/consultas.js`).

### 5.5 Lector de código de barras y PWA
- **Lector USB:** funciona como teclado; escanea en el buscador del POS y el producto se agrega solo (Enter).
- **Cámara del celular:** botón 📷. El navegador sólo permite la cámara con **HTTPS** (configura `SITE_ADDRESS`).
- **Instalar como app:** abre el sitio con HTTPS en Chrome/Edge → menú → *Instalar aplicación* (Android/PC) o Safari → *Compartir → Agregar a inicio* (iPhone).

---

## 6. Pruebas para la sustentación

```bash
# Carga (desde tu PC o el servidor)
docker run --rm -i -e BASE_URL=https://TU_DOMINIO -e PASSWORD='TuClaveAdmin' grafana/k6 run - < scripts/loadtest.js

# Tolerancia a fallas: el contenedor se reinicia solo (restart: unless-stopped)
docker compose exec backend kill 1   # simula la caída del proceso
sleep 5 && docker compose ps          # backend vuelve a estar "Up"

# Pérdida de datos y recuperación
./scripts/backup.sh
docker compose exec db psql -U mype -d mype_db -c "DELETE FROM venta_detalle; DELETE FROM ventas;"
./scripts/restore.sh latest

# Escalado vertical (AWS): detener instancia → Actions → Instance settings → Change instance type → t3.small → iniciar
```

Guion completo de las 7 demostraciones y la correspondencia con el sílabo: [`docs/arquitectura.md`](docs/arquitectura.md).

## 7. API REST (resumen)

Cabecera `Authorization: Bearer <token>`. El admin elige sucursal con `X-Sucursal-Id: <id>` o `all`.

| Ruta | Métodos | Rol |
|---|---|---|
| `/api/auth/login`, `/api/health`, `/api/config/public`, `/api/media/*` | POST / GET | público |
| `/api/dashboard` | GET | todos |
| `/api/productos` (+ `/categorias`, `/:id/stock`, `/:id/imagen`) | GET todos · POST/PUT/DELETE admin | |
| `/api/inventario/movimientos`, `/alertas`, `/stock`, `/traslados`, `/alertas/enviar` | GET todos · POST admin | |
| `/api/cajas/actual`, `/abrir`, `/:id/cerrar`, `/` | GET/POST | todos (vendedor: sólo la suya) |
| `/api/ventas` (+ `/:id/anular`, `/:id/comprobante/reenviar`) | GET/POST todos · anular/reenviar admin | |
| `/api/clientes` (+ `/:id/historial`) | GET/POST/PUT | todos |
| `/api/consultas/documento/:numero` | GET | todos |
| `/api/proveedores`, `/api/compras` (+ `/:id/recibir`, `/:id/anular`) | CRUD | admin |
| `/api/reportes/resumen`, `/api/reportes/excel/:tipo` | GET | admin |
| `/api/config`, `/logo`, `/sucursales`, `/series`, `/probar-correo` | GET todos · PUT/POST admin | |
| `/api/usuarios` | CRUD | admin |
| `/api/ventas/calcular` | POST (vista previa de promociones) | todos |
| `/api/creditos`, `/:clienteId`, `/:clienteId/abonos` | GET/POST | todos |
| `/api/promociones` (+ `/activas`) | GET todos · CRUD admin | |
| `/api/cotizaciones` (+ `/:id/pdf`, `/:id/anular`) | GET/POST | todos |
| `/api/inventario/vencimientos`, `/lotes` | GET | todos |
| `/api/productos/:id/presentaciones` | GET todos · CRUD admin | |
| `/api/auditoria` | GET | admin |

## 8. Desarrollo sin Docker (opcional)

```bash
# PostgreSQL local con la BD creada y backend/db/init.sql ejecutado
cd backend && npm install && DB_HOST=localhost npm run dev
cd frontend && npm install && npm run dev   # http://localhost:5173
```
