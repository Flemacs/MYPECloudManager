output "url" {
  description = "Dirección de la aplicación (HTTPS automático con Caddy + sslip.io)"
  value       = "https://${local.sitio}"
}

output "ip_publica" {
  value = aws_eip.app.public_ip
}

output "instance_id" {
  value = aws_instance.app.id
}

output "bucket_s3" {
  value = aws_s3_bucket.app.bucket
}

output "ssm_path" {
  description = "Ruta de los secretos en Parameter Store"
  value       = local.ssm_path
}

output "admin_email" {
  value = var.admin_email
}

output "admin_password" {
  description = "Contraseña inicial del administrador (terraform output -raw admin_password)"
  value       = random_password.admin.result
  sensitive   = true
}

output "dashboard" {
  value = "https://${var.region}.console.aws.amazon.com/cloudwatch/home?region=${var.region}#dashboards:name=${aws_cloudwatch_dashboard.app.dashboard_name}"
}

output "conectar" {
  description = "Consola en la EC2 sin SSH (requiere el plugin de Session Manager)"
  value       = "aws ssm start-session --target ${aws_instance.app.id} --region ${var.region}"
}

output "github_deploy_role_arn" {
  description = "Pon este valor en el secreto AWS_DEPLOY_ROLE_ARN del repositorio de GitHub"
  value       = var.github_repo == "" ? null : aws_iam_role.github_deploy[0].arn
}
