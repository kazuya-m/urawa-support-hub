resource "google_secret_manager_secret" "this" {
  for_each = toset(["SUPABASE_SERVICE_ROLE_KEY", "LINE_CHANNEL_ACCESS_TOKEN"])

  secret_id = each.key

  replication {
    auto {}
  }

  lifecycle {
    prevent_destroy = true
  }
}
