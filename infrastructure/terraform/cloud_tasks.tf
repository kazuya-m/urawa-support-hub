resource "google_cloud_tasks_queue" "notifications" {
  name     = "notifications"
  location = var.region

  rate_limits {
    max_concurrent_dispatches = 1
    max_dispatches_per_second = 500
  }

  retry_config {
    max_attempts       = 6
    max_retry_duration = "600s"
    min_backoff        = "20s"
    max_backoff        = "300s"
    max_doublings      = 4
  }

  lifecycle {
    prevent_destroy = true
  }
}
