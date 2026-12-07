# ===================== Monitoreo: alarmas, dashboard y presupuesto =====================
resource "aws_sns_topic" "alertas" {
  name = "${local.nombre}-alertas"
}

resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alertas.arn
  protocol  = "email"
  endpoint  = var.alerta_email # confirma el correo de suscripción que envía AWS
}

locals {
  dim  = { InstanceId = aws_instance.app.id }
  ns   = "MYPECloudManager" # namespace del agente y de la métrica de salud
}

resource "aws_cloudwatch_metric_alarm" "cpu" {
  alarm_name          = "${local.nombre}-cpu-alta"
  alarm_description   = "CPU de la EC2 por encima de 70% durante 10 minutos"
  namespace           = "AWS/EC2"
  metric_name         = "CPUUtilization"
  dimensions          = local.dim
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 2
  threshold           = 70
  comparison_operator = "GreaterThanThreshold"
  alarm_actions       = [aws_sns_topic.alertas.arn]
  ok_actions          = [aws_sns_topic.alertas.arn]
}

resource "aws_cloudwatch_metric_alarm" "status" {
  alarm_name          = "${local.nombre}-status-check"
  alarm_description   = "Falla de la instancia o del hardware: AWS la recupera automáticamente"
  namespace           = "AWS/EC2"
  metric_name         = "StatusCheckFailed_System"
  dimensions          = local.dim
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 2
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  alarm_actions       = [aws_sns_topic.alertas.arn, "arn:aws:automate:${var.region}:ec2:recover"]
}

resource "aws_cloudwatch_metric_alarm" "memoria" {
  alarm_name          = "${local.nombre}-memoria-alta"
  alarm_description   = "Memoria por encima de 85% (agente de CloudWatch)"
  namespace           = local.ns
  metric_name         = "mem_used_percent"
  dimensions          = local.dim
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 2
  threshold           = 85
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alertas.arn]
}

resource "aws_cloudwatch_metric_alarm" "disco" {
  alarm_name          = "${local.nombre}-disco-lleno"
  alarm_description   = "Disco raíz por encima de 80%"
  namespace           = local.ns
  metric_name         = "disk_used_percent"
  dimensions          = { InstanceId = aws_instance.app.id, path = "/", fstype = "ext4" }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 80
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alertas.arn]
}

# Salud de la aplicación: scripts/healthcheck-metric.sh publica AppHealthy (1 = ok) cada minuto
resource "aws_cloudwatch_metric_alarm" "app" {
  alarm_name          = "${local.nombre}-app-caida"
  alarm_description   = "La API no responde /api/health (o la métrica dejó de llegar)"
  namespace           = local.ns
  metric_name         = "AppHealthy"
  dimensions          = local.dim
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alertas.arn]
  ok_actions          = [aws_sns_topic.alertas.arn]
}

resource "aws_cloudwatch_dashboard" "app" {
  dashboard_name = "${local.nombre}"
  dashboard_body = jsonencode({
    widgets = [
      { type = "text", x = 0, y = 0, width = 24, height = 2,
        properties = { markdown = "# MYPE Cloud Manager · ${var.entorno}\nEC2 `${aws_instance.app.id}` · https://${local.sitio} · bucket `${aws_s3_bucket.app.bucket}`" } },
      { type = "metric", x = 0, y = 2, width = 8, height = 6,
        properties = { title = "CPU (%)", region = var.region, stat = "Average", period = 300, view = "timeSeries",
          metrics = [["AWS/EC2", "CPUUtilization", "InstanceId", aws_instance.app.id]] } },
      { type = "metric", x = 8, y = 2, width = 8, height = 6,
        properties = { title = "Memoria y swap (%)", region = var.region, stat = "Average", period = 300, view = "timeSeries",
          metrics = [[local.ns, "mem_used_percent", "InstanceId", aws_instance.app.id], [local.ns, "swap_used_percent", "InstanceId", aws_instance.app.id]] } },
      { type = "metric", x = 16, y = 2, width = 8, height = 6,
        properties = { title = "Salud de la API (1 = OK)", region = var.region, stat = "Minimum", period = 60, view = "timeSeries",
          metrics = [[local.ns, "AppHealthy", "InstanceId", aws_instance.app.id]], yAxis = { left = { min = 0, max = 1.2 } } } },
      { type = "metric", x = 0, y = 8, width = 12, height = 6,
        properties = { title = "Red (bytes)", region = var.region, stat = "Sum", period = 300, view = "timeSeries",
          metrics = [["AWS/EC2", "NetworkIn", "InstanceId", aws_instance.app.id], ["AWS/EC2", "NetworkOut", "InstanceId", aws_instance.app.id]] } },
      { type = "alarm", x = 12, y = 8, width = 12, height = 6,
        properties = { title = "Alarmas", alarms = [aws_cloudwatch_metric_alarm.cpu.arn, aws_cloudwatch_metric_alarm.memoria.arn,
          aws_cloudwatch_metric_alarm.disco.arn, aws_cloudwatch_metric_alarm.app.arn, aws_cloudwatch_metric_alarm.status.arn] } },
    ]
  })
}

# Alerta de costos: correo al llegar al 50%, 80% y 100% del presupuesto
resource "aws_budgets_budget" "mensual" {
  name         = "${local.nombre}-presupuesto"
  budget_type  = "COST"
  limit_amount = tostring(var.presupuesto_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  dynamic "notification" {
    for_each = [50, 80, 100]
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value
      threshold_type             = "PERCENTAGE"
      notification_type          = "ACTUAL"
      subscriber_email_addresses = [var.alerta_email]
    }
  }
}
