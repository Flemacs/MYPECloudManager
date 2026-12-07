# ===================== EC2 con Docker =====================
data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"] # Canonical
  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-${var.arquitectura == "arm64" ? "arm64" : "amd64"}-server-*"]
  }
}

# IP fija: el dominio sslip.io y el certificado HTTPS no cambian al reiniciar la instancia
resource "aws_eip" "app" {
  domain = "vpc"
  tags   = { Name = "${local.nombre}-eip" }
}

resource "aws_instance" "app" {
  ami                    = data.aws_ami.ubuntu.id
  instance_type          = var.instance_type
  subnet_id              = aws_subnet.publica.id
  vpc_security_group_ids = [aws_security_group.app.id]
  iam_instance_profile   = aws_iam_instance_profile.ec2.name
  monitoring             = false # métricas cada 5 min (gratis); el agente envía memoria y disco

  # IMDSv2 obligatorio; hop limit 2 para que los contenedores usen el rol IAM
  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 2
    http_endpoint               = "enabled"
  }

  root_block_device {
    volume_size           = var.disco_gb
    volume_type           = "gp3"
    encrypted             = true
    delete_on_termination = true
  }

  user_data = templatefile("${path.module}/user_data.sh.tftpl", {
    region      = var.region
    ssm_path    = local.ssm_path
    repo_url    = var.repo_url
    repo_branch = var.repo_branch
    ghcr_owner  = var.ghcr_owner
  })
  user_data_replace_on_change = false

  tags = { Name = "${local.nombre}-app" }

  depends_on = [aws_ssm_parameter.texto, aws_ssm_parameter.secreto]
}

resource "aws_eip_association" "app" {
  instance_id   = aws_instance.app.id
  allocation_id = aws_eip.app.id
}
