resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = var.workload_identity.pool_id
  display_name              = var.workload_identity.pool_display_name
  description               = var.workload_identity.pool_description

  lifecycle {
    prevent_destroy = true
  }
}

resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = var.workload_identity.provider_id
  display_name                       = var.workload_identity.provider_display_name
  description                        = var.workload_identity.provider_description
  attribute_mapping                  = var.workload_identity.attribute_mapping
  attribute_condition                = var.workload_identity.attribute_condition

  oidc {
    issuer_uri        = var.workload_identity.issuer_uri
    allowed_audiences = var.workload_identity.allowed_audiences
  }

  lifecycle {
    prevent_destroy = true
  }
}
