locals {
  members = merge(
    { for name, sa in google_service_account.this : name => "serviceAccount:${sa.email}" },
    var.external_members,
  )

  grants = {
    for scope in ["project", "artifact_registry", "queue", "service"] : scope => merge([
      for member, roles in var.iam[scope] : {
        for role in roles : "${member} ${role}" => { member = member, role = role }
      }
    ]...)
  }

  target_grants = {
    for scope in ["jobs", "secrets", "service_accounts"] : scope => merge(flatten([
      for target, members in var.iam[scope] : [
        for member, roles in members : {
          for role in roles : "${target} ${member} ${role}" => { target = target, member = member, role = role }
        }
      ]
    ])...)
  }
}

resource "google_project_iam_member" "this" {
  for_each = local.grants.project

  project = var.project_id
  role    = each.value.role
  member  = local.members[each.value.member]
}

resource "google_artifact_registry_repository_iam_member" "app" {
  for_each = local.grants.artifact_registry

  repository = google_artifact_registry_repository.app.name
  location   = google_artifact_registry_repository.app.location
  role       = each.value.role
  member     = local.members[each.value.member]
}

resource "google_cloud_tasks_queue_iam_member" "notifications" {
  for_each = local.grants.queue

  name     = google_cloud_tasks_queue.notifications.name
  location = google_cloud_tasks_queue.notifications.location
  role     = each.value.role
  member   = local.members[each.value.member]
}

resource "google_cloud_run_v2_service_iam_member" "app" {
  for_each = local.grants.service

  name     = google_cloud_run_v2_service.app.name
  location = google_cloud_run_v2_service.app.location
  role     = each.value.role
  member   = local.members[each.value.member]
}

resource "google_cloud_run_v2_job_iam_member" "this" {
  for_each = local.target_grants.jobs

  name     = google_cloud_run_v2_job.this[each.value.target].name
  location = google_cloud_run_v2_job.this[each.value.target].location
  role     = each.value.role
  member   = local.members[each.value.member]
}

resource "google_secret_manager_secret_iam_member" "this" {
  for_each = local.target_grants.secrets

  secret_id = google_secret_manager_secret.this[each.value.target].secret_id
  role      = each.value.role
  member    = local.members[each.value.member]
}

resource "google_service_account_iam_member" "this" {
  for_each = local.target_grants.service_accounts

  service_account_id = google_service_account.this[each.value.target].name
  role               = each.value.role
  member             = local.members[each.value.member]
}
