# ===================== Red virtual (VPC) =====================
data "aws_availability_zones" "az" {
  state = "available"
}

locals {
  nombre = "mype-${var.entorno}"
}

resource "aws_vpc" "main" {
  cidr_block           = "10.20.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags                 = { Name = "${local.nombre}-vpc" }
}

resource "aws_internet_gateway" "igw" {
  vpc_id = aws_vpc.main.id
  tags   = { Name = "${local.nombre}-igw" }
}

# Subred pública: la EC2 con la aplicación
resource "aws_subnet" "publica" {
  vpc_id                  = aws_vpc.main.id
  cidr_block              = "10.20.1.0/24"
  availability_zone       = data.aws_availability_zones.az.names[0]
  map_public_ip_on_launch = false # se usa Elastic IP
  tags                    = { Name = "${local.nombre}-publica" }
}

# Subredes privadas (sin salida a Internet, sin NAT = sin costo): reservadas para Amazon RDS en una evolución
resource "aws_subnet" "privada" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = "10.20.${11 + count.index}.0/24"
  availability_zone = data.aws_availability_zones.az.names[count.index]
  tags              = { Name = "${local.nombre}-privada-${count.index + 1}" }
}

resource "aws_route_table" "publica" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.igw.id
  }
  tags = { Name = "${local.nombre}-rt-publica" }
}

resource "aws_route_table_association" "publica" {
  subnet_id      = aws_subnet.publica.id
  route_table_id = aws_route_table.publica.id
}

# ===================== Security Group =====================
resource "aws_security_group" "app" {
  name        = "${local.nombre}-sg"
  description = "MYPE Cloud Manager: HTTP/HTTPS publico; SSH solo desde IP autorizada"
  vpc_id      = aws_vpc.main.id

  ingress {
    description = "HTTP (redireccion a HTTPS y validacion Let's Encrypt)"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTPS"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  dynamic "ingress" {
    for_each = var.ssh_cidr == "" ? [] : [var.ssh_cidr]
    content {
      description = "SSH administrativo"
      from_port   = 22
      to_port     = 22
      protocol    = "tcp"
      cidr_blocks = [ingress.value]
    }
  }

  egress {
    description = "Salida a Internet (actualizaciones, S3, SES, Nubefact)"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${local.nombre}-sg" }
}
