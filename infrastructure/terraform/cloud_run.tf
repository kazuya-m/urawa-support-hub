locals {
  placeholder_image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.app.repository_id}/app:latest"

  env = {
    "urawa-support-hub" = merge(lookup(var.extra_env, "urawa-support-hub", {}), {
      SUPABASE_URL = var.supabase_url
    })
    "collect-tickets" = merge(lookup(var.extra_env, "collect-tickets", {}), {
      SUPABASE_URL                = var.supabase_url
      GC_PROJECT_ID               = var.project_id
      CLOUD_TASKS_SERVICE_ACCOUNT = google_service_account.this[var.cloud_tasks_invoker].email
      CLOUD_RUN_NOTIFICATION_URL  = var.notification_url
    })
    "send-summary" = merge(lookup(var.extra_env, "send-summary", {}), {
      SUPABASE_URL = var.supabase_url
    })
  }

  jobs = {
    "collect-tickets" = {
      args        = ["deno", "run", "--allow-net", "--allow-env", "--allow-read", "--allow-write", "--allow-run", "--allow-sys", "src/entrypoints/job/collectTickets.ts"]
      memory      = "2Gi"
      timeout     = "600s"
      max_retries = 2
      secrets     = ["SUPABASE_SERVICE_ROLE_KEY"]
    }
    "send-summary" = {
      args        = ["deno", "run", "--allow-net", "--allow-env", "--allow-read", "--allow-sys", "src/entrypoints/job/sendSummary.ts"]
      memory      = "512Mi"
      timeout     = "120s"
      max_retries = 0
      secrets     = ["SUPABASE_SERVICE_ROLE_KEY", "LINE_CHANNEL_ACCESS_TOKEN"]
    }
  }
}

resource "google_cloud_run_v2_service" "app" {
  name     = "urawa-support-hub"
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"

  template {
    service_account                  = google_service_account.this["cloud_run"].email
    timeout                          = "300s"
    max_instance_request_concurrency = 1

    scaling {
      min_instance_count = 0
      max_instance_count = 1
    }

    containers {
      image = local.placeholder_image

      ports {
        name           = "http1"
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1000m"
          memory = "512Mi"
        }
        cpu_idle          = true
        startup_cpu_boost = true
      }

      dynamic "env" {
        for_each = local.env["urawa-support-hub"]
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = google_secret_manager_secret.this
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = env.value.secret_id
              version = "latest"
            }
          }
        }
      }
    }
  }

  traffic {
    type    = "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST"
    percent = 100
  }

  lifecycle {
    # gcloud がデプロイのたびに書き換える項目
    ignore_changes = [
      client,
      client_version,
      template[0].labels,
      template[0].containers[0].name,
      template[0].containers[0].image,
    ]
  }
}

resource "google_cloud_run_v2_job" "this" {
  for_each = local.jobs

  name     = each.key
  location = var.region

  template {
    task_count = 1

    template {
      service_account = google_service_account.this["cloud_run"].email
      timeout         = each.value.timeout
      max_retries     = each.value.max_retries

      containers {
        image = local.placeholder_image
        args  = each.value.args

        resources {
          limits = {
            cpu    = "1000m"
            memory = each.value.memory
          }
        }

        dynamic "env" {
          for_each = local.env[each.key]
          content {
            name  = env.key
            value = env.value
          }
        }

        dynamic "env" {
          for_each = toset(each.value.secrets)
          content {
            name = env.key
            value_source {
              secret_key_ref {
                secret  = google_secret_manager_secret.this[env.key].secret_id
                version = "latest"
              }
            }
          }
        }
      }
    }
  }

  lifecycle {
    # gcloud がデプロイのたびに書き換える項目
    ignore_changes = [
      client,
      client_version,
      template[0].labels,
      template[0].template[0].containers[0].name,
      template[0].template[0].containers[0].image,
    ]
  }
}
