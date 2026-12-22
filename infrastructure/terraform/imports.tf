locals {
  regional = "projects/${var.project_id}/locations/${var.region}"
  pool     = "projects/${var.project_id}/locations/global/workloadIdentityPools/${var.workload_identity.pool_id}"

  import_emails = {
    for name, sa in var.service_accounts : name => "${sa.account_id}@${var.project_id}.iam.gserviceaccount.com"
  }
  import_members = merge(
    { for name, email in local.import_emails : name => "serviceAccount:${email}" },
    var.external_members,
  )
}

import {
  to = google_cloud_run_v2_service.app
  id = "${local.regional}/services/urawa-support-hub"
}

import {
  for_each = local.jobs
  to       = google_cloud_run_v2_job.this[each.key]
  id       = "${local.regional}/jobs/${each.key}"
}

import {
  for_each = local.schedules
  to       = google_cloud_scheduler_job.this[each.key]
  id       = "${local.regional}/jobs/${each.key}"
}

import {
  to = google_cloud_tasks_queue.notifications
  id = "${local.regional}/queues/notifications"
}

import {
  to = google_artifact_registry_repository.app
  id = "${local.regional}/repositories/urawa-support-hub"
}

import {
  for_each = toset(["SUPABASE_SERVICE_ROLE_KEY", "LINE_CHANNEL_ACCESS_TOKEN"])
  to       = google_secret_manager_secret.this[each.key]
  id       = "projects/${var.project_id}/secrets/${each.key}"
}

import {
  for_each = local.import_emails
  to       = google_service_account.this[each.key]
  id       = "projects/${var.project_id}/serviceAccounts/${each.value}"
}

import {
  to = google_iam_workload_identity_pool.github
  id = local.pool
}

import {
  to = google_iam_workload_identity_pool_provider.github
  id = "${local.pool}/providers/${var.workload_identity.provider_id}"
}

import {
  for_each = local.grants.project
  to       = google_project_iam_member.this[each.key]
  id       = "${var.project_id} ${each.value.role} ${local.import_members[each.value.member]}"
}

import {
  for_each = local.grants.artifact_registry
  to       = google_artifact_registry_repository_iam_member.app[each.key]
  id       = "${local.regional}/repositories/urawa-support-hub ${each.value.role} ${local.import_members[each.value.member]}"
}

import {
  for_each = local.grants.queue
  to       = google_cloud_tasks_queue_iam_member.notifications[each.key]
  id       = "${local.regional}/queues/notifications ${each.value.role} ${local.import_members[each.value.member]}"
}

import {
  for_each = local.grants.service
  to       = google_cloud_run_v2_service_iam_member.app[each.key]
  id       = "${local.regional}/services/urawa-support-hub ${each.value.role} ${local.import_members[each.value.member]}"
}

import {
  for_each = local.target_grants.jobs
  to       = google_cloud_run_v2_job_iam_member.this[each.key]
  id       = "${local.regional}/jobs/${each.value.target} ${each.value.role} ${local.import_members[each.value.member]}"
}

import {
  for_each = local.target_grants.secrets
  to       = google_secret_manager_secret_iam_member.this[each.key]
  id       = "projects/${var.project_id}/secrets/${each.value.target} ${each.value.role} ${local.import_members[each.value.member]}"
}

import {
  for_each = local.target_grants.service_accounts
  to       = google_service_account_iam_member.this[each.key]
  id       = "projects/${var.project_id}/serviceAccounts/${local.import_emails[each.value.target]} ${each.value.role} ${local.import_members[each.value.member]}"
}
