# Arquitectura de MYPE Cloud Manager

## 1. Diagrama general

```mermaid
flowchart TB
    U["👤 Administrador / Vendedor<br/>PC · Celular"] -->|HTTPS 443| IGW

    subgraph AWS["AWS Cloud (región us-east-1)"]
      IGW[Internet Gateway]
      subgraph VPC["VPC 10.0.0.0/16"]
        subgraph PUB["Subred pública 10.0.1.0/24"]
          SG{{"Security Group<br/>22: tu IP · 80/443: todos"}}
          subgraph EC2["EC2 Ubuntu 24.04 + Docker Compose"]
            subgraph FN["red Docker: frontnet"]
              CADDY["caddy<br/>HTTPS / proxy"]
              FE["frontend<br/>Nginx + React"]
            end
            BE["backend<br/>Node.js + Express"]
            subgraph BN["red Docker: backnet (internal)"]
              DB[("db<br/>PostgreSQL 16<br/>volumen pgdata")]
            end
          end
        end
      end
      S3[("Amazon S3<br/>media/ imágenes · db/ respaldos")]
      SES["Amazon SES<br/>alertas por correo"]
      CW["CloudWatch<br/>métricas · logs · alarmas"]
      IAM["IAM Role<br/>mínimo privilegio"]
    end

    IGW --> SG --> CADDY --> FE -->|/api| BE --> DB
    BE -.-> FN
    EC2 -->|backup.sh| S3
    BE -->|fotos de productos| S3
    BE -->|SMTP| SES
    BE -.->|HTTPS| EXT["Nubefact (SUNAT)<br/>Decolecta (DNI/RUC)"]
    EC2 -->|agente + awslogs| CW
    IAM -.-> EC2
```

## 2. Flujo de una petición

1. El usuario abre `https://dominio` → llega al **Security Group** (sólo 80/443 abiertos al público).
2. **Caddy** termina TLS y reenvía a **frontend** (Nginx).
3. Nginx entrega la SPA de React; las rutas `/api/*` las reenvía a **backend:4000**.
4. El backend valida el **JWT** y el **rol**, ejecuta la lógica y consulta **PostgreSQL** por la red `backnet`.
5. `backnet` es `internal: true`: la base de datos no tiene puerto publicado ni salida a Internet.
6. `backup.sh` genera `pg_dump` y lo sube a **S3** usando el **rol IAM** de la instancia (sin llaves en disco).
7. CloudWatch recibe métricas (CPU, memoria, disco) y logs de los contenedores.

## 3. Modelo de datos (v2)

```mermaid
erDiagram
    sucursales ||--o{ usuarios : asigna
    sucursales ||--o{ inventario : guarda
    productos ||--o{ inventario : "stock por sucursal"
    categorias ||--o{ productos : agrupa
    usuarios ||--o{ cajas : abre
    sucursales ||--o{ cajas : tiene
    cajas ||--o{ ventas : registra
    clientes ||--o{ ventas : compra
    ventas ||--|{ venta_detalle : contiene
    productos ||--o{ venta_detalle : "se vende en"
    ventas ||--o| comprobantes : "boleta/factura"
    series ||--o{ comprobantes : numera
    proveedores ||--o{ compras : abastece
    compras ||--|{ compra_detalle : contiene
    productos ||--o{ movimientos_inventario : kardex
    ventas ||--o{ movimientos_inventario : genera
    compras ||--o{ movimientos_inventario : genera

    productos {
        int id PK
        string codigo UK
        string codigo_barras UK
        numeric precio
        numeric costo
        string imagen_key "objeto en S3"
    }
    inventario {
        int producto_id PK
        int sucursal_id PK
        int stock
    }
    cajas {
        numeric monto_apertura
        numeric esperado_efectivo
        numeric monto_contado
        numeric diferencia
    }
    ventas {
        numeric total
        string metodo_pago
        numeric vuelto
        string estado
    }
    venta_detalle {
        numeric precio_unitario
        numeric costo_unitario "para utilidad"
    }
    comprobantes {
        string serie
        int numero
        numeric op_gravada
        numeric igv
        string estado "SUNAT"
    }
```

Decisiones clave:
- El **stock** sólo cambia por movimientos o ventas (trazabilidad completa).
- La venta se registra en **una transacción** con `SELECT … FOR UPDATE`: no se vende más de lo que hay, aun con varios vendedores a la vez.
- El precio se toma de la BD, no del navegador (el cliente no puede alterar totales).
- Baja lógica de productos para conservar el historial.
- El **costo** se guarda en cada línea de venta: la utilidad histórica no cambia si luego sube el costo.
- La numeración de comprobantes usa `SELECT … FOR UPDATE` sobre la serie: no hay números duplicados ni saltos.
- El envío a SUNAT y los correos se hacen **fuera de la transacción**: si el servicio externo falla, la venta no se pierde y el comprobante queda para reenvío.

## 4. Recursos de los contenedores

| Servicio | Imagen | Límite RAM | Red | Puerto público |
|---|---|---|---|---|
| caddy | caddy:2-alpine | 64 MB | frontnet | 80, 443 |
| frontend | mype-frontend (nginx) | 64 MB | frontnet | — |
| backend | mype-backend (node:20) | 256 MB | frontnet + backnet | — |
| db | postgres:16-alpine | 384 MB | backnet | — |

Total ≈ 770 MB: entra en una instancia de 1 GB (+ swap de 2 GB creado por `setup-server.sh`).

## 5. Correspondencia con el sílabo

| Tema | Evidencia en el proyecto |
|---|---|
| Computación en nube / tipos de deployment | Nube pública AWS, modelo IaaS (EC2) |
| Sistemas distribuidos | 4 servicios + servicios externos (S3, SES, Nubefact, Decolecta) por HTTP; multisucursal sobre una BD central |
| Virtualización / máquinas virtuales | Instancia EC2 |
| Gestión de contenedores | Dockerfiles, imagen multi-etapa, usuario no root, healthchecks |
| Plataformas multicontenedor / orquestación | `docker-compose.yml`, `depends_on` con `service_healthy`, `restart` |
| Redes virtuales | VPC, subred pública, Security Group, redes Docker `frontnet`/`backnet` |
| Almacenamiento Cloud | S3 para imágenes (`media/`) y respaldos (`db/`) con ciclo de vida; volúmenes `pgdata` y `uploads` |
| Bases de datos SQL | PostgreSQL, transacciones, integridad referencial |
| Monitoreo | CloudWatch (métricas, agente, logs `awslogs`, alarmas), `/api/health`; alertas de negocio por correo (SES) |
| Escalabilidad y elasticidad | Escalado vertical (cambio de tipo de instancia); propuesta horizontal abajo |
| Scheduling | Límites de CPU/RAM por contenedor; respaldos programados con cron |
| Tolerancia a fallas / resiliencia | `restart: unless-stopped`, healthchecks, respaldo y restauración |
| Buenas prácticas / seguridad | HTTPS, JWT, bcrypt, IAM mínimo privilegio, BD sin exponer, SSH restringido |
| Kubernetes | `k8s/`: Deployments, StatefulSet, Services, Ingress, HPA y NetworkPolicy en k3s |
| Infraestructura como código | `infra/terraform/`: VPC, EC2, S3, IAM, SSM, CloudWatch, SNS y presupuesto |
| DevOps / CI-CD | GitHub Actions: pruebas automáticas, imágenes multi-arquitectura en GHCR, despliegue por SSM con OIDC |
| Seguridad cloud | Secretos cifrados en SSM (KMS), IMDSv2, Session Manager sin SSH, mínimo privilegio, límite de intentos de login, auditoría |
| Resiliencia (auto-recuperación) | Alarma de *status check* con acción `ec2:recover`; *liveness probes* y autocuración de pods en Kubernetes |
| Centro de datos | Comparación costo/tiempo de un servidor físico vs. EC2 por horas |

## 6. Pipeline de CI/CD

```mermaid
flowchart LR
  DEV[git push main] --> CI[CI: Jest + PostgreSQL<br/>build web · terraform validate · kubeconform]
  CI --> BUILD[Build multi-arch<br/>amd64 + arm64]
  BUILD --> GHCR[(GitHub Container Registry)]
  BUILD --> OIDC[OIDC → rol IAM temporal]
  OIDC --> SSM[SSM SendCommand]
  SSM --> EC2[EC2: deploy.sh<br/>.env desde Parameter Store<br/>pull + up + health]
  GHCR --> EC2
  EC2 --> SMOKE[Prueba de humo /api/health]
```

## 7. Evolución propuesta (escalado horizontal)

```
Route 53 → Application Load Balancer → Auto Scaling Group (2+ EC2 con frontend+backend)
                                          └──► Amazon RDS PostgreSQL (subred privada, Multi‑AZ)
```
La API es *stateless* (JWT, sin sesiones en memoria), por lo que puede replicarse sin cambios de código; sólo se mueve la BD a RDS (`DB_HOST`). No se implementa en la v1 por costo (ALB y RDS consumen créditos).

## 7. Guion de las 7 demostraciones

| # | Demo | Qué mostrar | Comandos / consola |
|---|---|---|---|
| 1 | Máquina virtual | Instancia, tipo, SO, estado, conexión SSH | Consola EC2; `ssh`, `uname -a`, `free -h`, `nproc` |
| 2 | Contenedores | 4 contenedores sanos, imágenes, redes, volúmenes | `docker compose ps`, `docker images`, `docker network ls`, `docker volume ls` |
| 3 | Redes virtuales | VPC, subred, rutas, Security Group; BD no accesible | Consola VPC; desde tu PC `nc -zv IP 5432` → falla |
| 4 | Almacenamiento | Subir foto de producto → aparece en `media/` del bucket; registrar venta → respaldo → `db/` | Consola S3; `./scripts/backup.sh` |
| 5 | Monitoreo | CPU, memoria, logs, alarma; vender hasta cruzar el stock mínimo → llega el correo | CloudWatch → Metrics / Log groups / Alarms |
| 6 | Escalabilidad | Prueba de carga, CPU sube; cambio a t3.small; repetir y comparar p95 | `k6` + `docker stats` + CloudWatch |
| 7 | Tolerancia a fallas | Caída de un contenedor y auto‑reinicio; borrado de datos y restauración | `docker compose exec backend kill 1` (simula caída del proceso); `./scripts/restore.sh latest` |

> Con una sola EC2 se demuestra **recuperación** (respaldos y reinicio automático), no **alta disponibilidad**. Explícalo así ante el docente.
