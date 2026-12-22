resource "google_service_account" "this" {
  for_each = var.service_accounts

  account_id   = each.value.account_id
  display_name = each.value.display_name
  description  = each.value.description

  lifecycle {
    prevent_destroy = true
  }
}
