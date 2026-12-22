locals {
  schedules = {
    "daily-ticket-collection" = {
      description = "Daily ticket collection for Urawa Reds"
      schedule    = "0 5 * * *"
      job         = "collect-tickets"
      retry_count = 3
      min_backoff = "30s"
      max_backoff = "300s"
    }
    "monthly-ticket-summary" = {
      description = "Monthly ticket summary for Urawa Reds supporters"
      schedule    = "0 20 1 * *"
      job         = "send-summary"
      retry_count = 0
      min_backoff = "10s"
      max_backoff = "60s"
    }
  }
}

resource "google_cloud_scheduler_job" "this" {
  for_each = local.schedules

  name             = each.key
  region           = var.region
  description      = each.value.description
  schedule         = each.value.schedule
  time_zone        = "Asia/Tokyo"
  attempt_deadline = "60s"
  paused           = false

  http_target {
    uri         = "https://run.googleapis.com/v2/${google_cloud_run_v2_job.this[each.value.job].id}:run"
    http_method = "POST"
    headers     = { "Content-Type" = "application/json" }
    body        = base64encode("{}")

    oauth_token {
      service_account_email = google_service_account.this["scheduler"].email
    }
  }

  retry_config {
    retry_count          = each.value.retry_count
    min_backoff_duration = each.value.min_backoff
    max_backoff_duration = each.value.max_backoff
    max_retry_duration   = "0s"
    max_doublings        = 5
  }
}
