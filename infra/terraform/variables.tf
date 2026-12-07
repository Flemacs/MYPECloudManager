variable "region" {
  description = "Región de AWS"
  type        = string
  default     = "us-east-1"
}

variable "entorno" {
  description = "Nombre del entorno (prod, demo...)"
  type        = string
  default     = "prod"
}

variable "instance_type" {
  description = "Tipo de instancia EC2 (t3.micro / t3.small; t4g.* si arquitectura = arm64)"
  type        = string
  default     = "t3.micro"
}

variable "arquitectura" {
  description = "x86_64 o arm64 (Graviton)"
  type        = string
  default     = "x86_64"
  validation {
    condition     = contains(["x86_64", "arm64"], var.arquitectura)
    error_message = "Usa x86_64 o arm64."
  }
}

variable "disco_gb" {
  description = "Tamaño del disco raíz (GB)"
  type        = number
  default     = 20
}

variable "alerta_email" {
  description = "Correo que recibe alarmas de CloudWatch y del presupuesto (confirma la suscripción que llega por correo)"
  type        = string
}

variable "presupuesto_usd" {
  description = "Presupuesto mensual en USD para la alerta de costos"
  type        = number
  default     = 10
}

variable "ssh_cidr" {
  description = "CIDR autorizado para SSH (ej. 190.12.34.56/32). Vacío = sin SSH; se usa AWS Systems Manager Session Manager"
  type        = string
  default     = ""
}

variable "repo_url" {
  description = "URL HTTPS del repositorio Git con el proyecto (público o con token). Vacío = copias el código manualmente"
  type        = string
  default     = ""
}

variable "repo_branch" {
  type    = string
  default = "main"
}

variable "ghcr_owner" {
  description = "Usuario/organización de GitHub donde CI publica las imágenes (ghcr.io/<owner>/mype-*). Vacío = se construyen en la EC2"
  type        = string
  default     = ""
}

variable "github_repo" {
  description = "owner/repo de GitHub autorizado a desplegar con OIDC (sin llaves). Vacío = no se crea el rol de despliegue"
  type        = string
  default     = ""
}

variable "admin_email" {
  type    = string
  default = "admin@mype.pe"
}
