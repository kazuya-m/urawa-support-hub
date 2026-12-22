terraform {
  required_version = "1.17.3"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "8.12.0"
    }
  }

  backend "gcs" {
    prefix = "urawa-support-hub"
  }
}

provider "google" {
  project = var.project_id
  region  = var.region

  add_terraform_attribution_label = false
  deletion_policy                 = "PREVENT"
}
