# ===================== Secretos en AWS Systems Manager Parameter Store =====================
# La EC2 los lee al desplegar (scripts/load-ssm-env.sh) y genera el .env: no hay contraseñas en Git.
# Tokens de integraciones (SMTP, Nubefact, Decolecta, GHCR) se cargan aparte con scripts/ssm-put.sh
# para que no queden guardados en el estado de Terraform.
resource "random_password" "db" {
  length  = 24
  special = false
}

resource "random_password" "jwt" {
  length  = 48
  special = false
}

resource "random_password" "admin" {
  length  = 14
  special = false
}

locals {
  ssm_path = "/mype/${var.entorno}"
  sitio    = "${replace(aws_eip.app.public_ip, ".", "-")}.sslip.io"

  # Las claves dependen sólo de variables conocidas al planificar (requisito de for_each)
  parametros_texto = merge(
    {
      POSTGRES_USER = "mype"
      POSTGRES_DB   = "mype_db"
      ADMIN_EMAIL   = var.admin_email
      S3_BUCKET     = aws_s3_bucket.app.bucket
      AWS_REGION    = var.region
      SITE_ADDRESS  = local.sitio
      ALERT_EMAIL   = var.alerta_email
    },
    var.ghcr_owner == "" ? {} : { GHCR_OWNER = lower(var.ghcr_owner) }
  )
}

resource "aws_ssm_parameter" "texto" {
  for_each = local.parametros_texto
  name     = "${local.ssm_path}/${each.key}"
  type     = "String"
  value    = each.value
}

resource "aws_ssm_parameter" "secreto" {
  for_each = toset(["POSTGRES_PASSWORD", "JWT_SECRET", "ADMIN_PASSWORD"])
  name     = "${local.ssm_path}/${each.key}"
  type     = "SecureString" # cifrado con la clave administrada aws/ssm (KMS)
  value = {
    POSTGRES_PASSWORD = random_password.db.result
    JWT_SECRET        = random_password.jwt.result
    ADMIN_PASSWORD    = random_password.admin.result
  }[each.key]
}
