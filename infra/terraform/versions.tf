terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 5.70" }
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }
  # Opcional: guarda el estado en S3 para trabajar en equipo
  # backend "s3" {
  #   bucket = "mi-bucket-terraform-state"
  #   key    = "mype/terraform.tfstate"
  #   region = "us-east-1"
  # }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      Proyecto  = "MYPE Cloud Manager"
      Entorno   = var.entorno
      Gestion   = "terraform"
    }
  }
}
