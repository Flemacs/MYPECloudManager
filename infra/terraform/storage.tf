# ===================== Amazon S3: imágenes (media/) y respaldos (db/) =====================
resource "random_id" "bucket" {
  byte_length = 4
}

resource "aws_s3_bucket" "app" {
  bucket        = "${local.nombre}-${random_id.bucket.hex}"
  force_destroy = true # permite "terraform destroy" al terminar el curso
}

resource "aws_s3_bucket_public_access_block" "app" {
  bucket                  = aws_s3_bucket.app.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "app" {
  bucket = aws_s3_bucket.app.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_versioning" "app" {
  bucket = aws_s3_bucket.app.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "app" {
  bucket = aws_s3_bucket.app.id

  rule {
    id     = "respaldos-30-dias"
    status = "Enabled"
    filter {
      prefix = "db/"
    }
    expiration {
      days = 30
    }
    noncurrent_version_expiration {
      noncurrent_days = 7
    }
  }

  rule {
    id     = "imagenes-versiones-antiguas"
    status = "Enabled"
    filter {
      prefix = "media/"
    }
    noncurrent_version_expiration {
      noncurrent_days = 30
    }
  }
}
