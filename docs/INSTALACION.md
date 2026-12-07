# Guía de instalación rápida

> **PostgreSQL no se instala aparte.** Docker descarga la imagen oficial `postgres:16-alpine`,
> crea la base de datos y ejecuta `backend/db/init.sql` automáticamente la primera vez.

## Parte 1 · En tu PC (Windows)

1. Instala **Docker Desktop**: https://www.docker.com/products/docker-desktop
   - Durante la instalación deja marcado **"Use WSL 2"**. Reinicia si lo pide.
   - Abre Docker Desktop y espera a que diga **"Engine running"**.
2. Descomprime `mype-cloud-manager.zip` (por ejemplo en `C:\proyectos\`).
3. Abre **PowerShell** en esa carpeta:
   ```powershell
   cd C:\proyectos\mype-cloud-manager
   copy .env.example .env
   docker compose up -d --build
   ```
   La primera vez tarda 3–5 minutos (descarga imágenes y compila).
4. Verifica: `docker compose ps` → los 4 servicios en **running / healthy**.
5. Abre **http://localhost** → `admin@mype.pe` / `Admin123!`

### Ver la base de datos PostgreSQL
```powershell
docker compose exec db psql -U mype -d mype_db
# dentro de psql:
\dt                      -- lista de tablas
SELECT * FROM productos;
\q                       -- salir
```
Para usar pgAdmin/DBeaver desde tu PC, agrega temporalmente en `docker-compose.yml`, servicio `db`:
```yaml
    ports:
      - "127.0.0.1:5432:5432"
```
y conecta a `localhost:5432`, usuario/clave/base de tu `.env`. **No lo dejes en el servidor de la nube.**

### Cargar datos de demostración

Para que el sistema tenga contenido (gráficos, reportes, fiados, alertas) ejecuta, con el sistema levantado:

```powershell
docker compose exec backend node src/demo/seed.js
```

Tarda alrededor de 1 minuto y crea:

- 44 productos en 9 categorías (con presentaciones, granel y lotes con vencimiento), 5 proveedores y 21 clientes (personas y negocios con RUC, varios con fiado).
- 2 vendedores: `carla@mype.pe` (Principal) y `jorge@mype.pe` (Sucursal 2), contraseña `Vendedor123!`.
- 90 días de operación: unas 3 500 ventas con boletas y facturas, compras a proveedores, abonos de fiados, cotizaciones, cierres de caja diarios y algunas anulaciones con nota de crédito.
- Alertas listas para mostrar: productos con stock bajo y lotes por vencer.

Opciones: `--dias=60` cambia el periodo. El script no duplica datos si lo ejecutas dos veces.
Para volver a empezar desde cero: `docker compose down -v` y luego `docker compose up -d --build`.
Si Nubefact está configurado, las ventas de prueba se emiten solo como ticket (no se envía nada a SUNAT).

### Comandos del día a día
| Acción | Comando |
|---|---|
| Detener | `docker compose stop` |
| Iniciar | `docker compose start` |
| Ver logs | `docker compose logs -f backend` |
| Aplicar cambios de código | `docker compose up -d --build` |
| Reiniciar la BD desde cero (borra datos) | `docker compose down -v` y luego `up -d --build` |

## Parte 2 · Subirlo a la nube (AWS)

1. **Cuenta:** crea tu cuenta en aws.amazon.com (plan gratuito con créditos). Crea un **AWS Budget** de USD 5 con alerta a tu correo.
2. **Bucket S3:** S3 → *Create bucket* → `mype-tunombre` (acceso público bloqueado).
3. **Rol IAM:** IAM → *Policies* → *Create* → pega `infra/iam-policy-ec2.json` (cambia `NOMBRE-DE-TU-BUCKET`). Luego *Roles* → *Create role* → *EC2* → adjunta esa política y `CloudWatchAgentServerPolicy` → nombre `mype-ec2-role`.
4. **Instancia EC2:** EC2 → *Launch instance*
   - Ubuntu Server 24.04, tipo `t3.micro` o `t3.small`, disco 20 GB.
   - *Key pair*: crea uno y descarga el `.pem`.
   - *Security group*: SSH (22) solo **My IP**; HTTP (80) y HTTPS (443) desde Anywhere.
   - *Advanced details → IAM instance profile*: `mype-ec2-role`.
   - *Advanced details → Metadata response hop limit*: **2**.
5. **Subir el proyecto** (PowerShell en tu PC):
   ```powershell
   scp -i mi-llave.pem mype-cloud-manager.zip ubuntu@IP_PUBLICA:~
   ssh -i mi-llave.pem ubuntu@IP_PUBLICA
   ```
6. **En el servidor:**
   ```bash
   sudo apt-get install -y unzip && unzip mype-cloud-manager.zip && cd mype-cloud-manager
   sudo bash scripts/setup-server.sh     # instala Docker, swap y AWS CLI
   exit                                   # vuelve a entrar por ssh
   ```
7. **Configurar y levantar:**
   ```bash
   cd mype-cloud-manager
   cp .env.example .env
   nano .env
   ```
   Cambia como mínimo: `POSTGRES_PASSWORD`, `JWT_SECRET` (`openssl rand -hex 32`), `ADMIN_PASSWORD`,
   `S3_BUCKET=mype-tunombre`, `AWS_REGION=` (tu región) y `SITE_ADDRESS=` tu IP con guiones + `.sslip.io`
   (ej. IP `3.90.12.45` → `3-90-12-45.sslip.io`). Guarda con Ctrl+O, Enter, Ctrl+X.
   ```bash
   docker compose up -d --build
   docker compose ps
   ```
8. Abre **https://3-90-12-45.sslip.io** (con tu IP). El candado HTTPS lo pone Caddy automáticamente.
9. **Comprobar la conexión con S3:** `curl -s https://TU-DOMINIO/api/health` debe mostrar `"storage":"s3://..."`.
   Sube la foto de un producto y verás el archivo en el bucket, carpeta `media/`.
10. **Respaldos automáticos a S3:**
    ```bash
    ./scripts/backup.sh                    # prueba manual → carpeta db/ del bucket
    crontab -e                             # agrega la línea:
    0 2 * * * cd /home/ubuntu/mype-cloud-manager && ./scripts/backup.sh >> backups/backup.log 2>&1
    ```

Monitoreo con CloudWatch, correo, SUNAT y Oracle Cloud: ver `README.md`.

## Problemas frecuentes
| Síntoma | Solución |
|---|---|
| `docker: command not found` en el servidor | Cierra la sesión SSH y vuelve a entrar después de `setup-server.sh` |
| La página no carga desde Internet | Revisa el Security Group (80/443) y que `docker compose ps` esté *healthy* |
| HTTPS no funciona | `SITE_ADDRESS` debe coincidir con tu IP actual; mira `docker compose logs caddy` |
| `storage: local` en vez de `s3://` | Falta `S3_BUCKET` en `.env`, el rol IAM o el *hop limit* = 2 |
| La IP cambió tras apagar la instancia | Actualiza `SITE_ADDRESS` y ejecuta `docker compose up -d` |
| El build se queda sin memoria | Asegúrate de haber ejecutado `setup-server.sh` (crea 2 GB de swap) |
