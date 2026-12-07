# Infraestructura como código (Terraform)

Crea **toda** la infraestructura AWS con un solo comando:

| Archivo | Recursos |
|---|---|
| `network.tf` | VPC 10.20.0.0/16, subred pública, 2 subredes privadas (reservadas para RDS), Internet Gateway, tabla de rutas, Security Group (80/443; SSH opcional) |
| `compute.tf` | EC2 Ubuntu 24.04 con IMDSv2 y disco cifrado, Elastic IP, `user_data` que instala Docker, AWS CLI, agente de CloudWatch y despliega la app |
| `storage.tf` | Bucket S3 privado, cifrado, con versionado y reglas de ciclo de vida (`db/` 30 días) |
| `iam.tf` | Rol de la EC2 con mínimo privilegio, Session Manager (sin SSH), rol de despliegue para GitHub Actions con **OIDC** (sin llaves) |
| `secrets.tf` | Contraseñas aleatorias guardadas cifradas en **SSM Parameter Store** |
| `monitoring.tf` | SNS (correo), alarmas de CPU, memoria, disco, salud de la API y status check (con **auto-recuperación**), **dashboard de CloudWatch** y **presupuesto** con alertas |
| `outputs.tf` | URL, IP, bucket, contraseña inicial, enlace al dashboard, comando de conexión |

## Uso
```bash
# Requisitos: Terraform >= 1.5 y AWS CLI configurado (aws configure)
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars    # edita tu correo, repo, etc.
terraform init
terraform plan          # revisa lo que se va a crear
terraform apply         # ~3 min; luego 5-8 min más mientras la EC2 instala todo

terraform output url                     # https://IP-CON-GUIONES.sslip.io
terraform output -raw admin_password     # contraseña del admin
terraform output dashboard               # dashboard de CloudWatch
```
1. **Confirma el correo** de suscripción a las alarmas que te envía AWS (SNS).
2. Progreso de la instalación: `aws ssm start-session --target <instance_id>` y `sudo tail -f /var/log/mype-bootstrap.log`.
3. Si no usas `repo_url`, copia el código a `/opt/mype` y ejecuta `/opt/mype/scripts/deploy.sh`.

## Integraciones (tokens fuera de Terraform)
Desde la EC2 (o tu PC con `SSM_PATH=/mype/prod`):
```bash
./scripts/ssm-put.sh SMTP_HOST email-smtp.us-east-1.amazonaws.com
./scripts/ssm-put.sh SMTP_USER AKIAxxxx
./scripts/ssm-put.sh SMTP_PASS 'xxxx' --secure
./scripts/ssm-put.sh SMTP_FROM alertas@tudominio.com
./scripts/ssm-put.sh NUBEFACT_URL https://api.nubefact.com/api/v1/xxxx
./scripts/ssm-put.sh NUBEFACT_TOKEN 'xxxx' --secure
./scripts/ssm-put.sh DOCS_API_TOKEN 'xxxx' --secure
./scripts/deploy.sh          # regenera .env y reinicia
```

## Costos y limpieza
- Recursos pequeños, sin NAT Gateway ni Load Balancer. La IPv4 pública y la EC2 consumen créditos por hora.
- Detén la instancia entre demos: `aws ec2 stop-instances --instance-ids $(terraform output -raw instance_id)`.
- Al terminar el curso: `terraform destroy` (borra todo, incluido el bucket).
