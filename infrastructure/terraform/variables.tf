variable "project_id" {
  description = "GCP プロジェクト ID"
  type        = string
}

variable "region" {
  description = "Cloud Run・Scheduler・Cloud Tasks・Artifact Registry のリージョン"
  type        = string
}

variable "supabase_url" {
  description = "Supabase の Project URL"
  type        = string
}

variable "notification_url" {
  description = "通知送信エンドポイントの完全な URL"
  type        = string
}

variable "service_accounts" {
  description = "サービスアカウント。キーは用途（cicd・cloud_run・scheduler。Cloud Tasks の呼び出し元が別なら cloud_tasks も）"
  type = map(object({
    account_id   = string
    display_name = optional(string)
    description  = optional(string)
  }))

  validation {
    condition     = length(setsubtract(["cicd", "cloud_run", "scheduler"], keys(var.service_accounts))) == 0
    error_message = "service_accounts には cicd・cloud_run・scheduler が必要です。"
  }
}

variable "cloud_tasks_invoker" {
  description = "Cloud Tasks が通知エンドポイントを呼ぶときのサービスアカウント（service_accounts のキー）"
  type        = string

  validation {
    condition     = contains(keys(var.service_accounts), var.cloud_tasks_invoker)
    error_message = "cloud_tasks_invoker は service_accounts のキーから選んでください。"
  }
}

variable "extra_env" {
  description = "アプリが使わないが Cloud Run に残っている環境変数。キーはサービス・ジョブの名前"
  type        = map(map(string))
  default     = {}

  validation {
    condition     = length(setsubtract(keys(var.extra_env), ["urawa-support-hub", "collect-tickets", "send-summary"])) == 0
    error_message = "extra_env のキーは urawa-support-hub・collect-tickets・send-summary のいずれかです。"
  }
}

variable "workload_identity" {
  description = "GitHub Actions 用の Workload Identity Federation のプールとプロバイダ"
  type = object({
    pool_id               = string
    pool_display_name     = optional(string)
    pool_description      = optional(string)
    provider_id           = string
    provider_display_name = optional(string)
    provider_description  = optional(string)
    issuer_uri            = string
    allowed_audiences     = optional(list(string))
    attribute_mapping     = map(string)
    attribute_condition   = optional(string)
  })
}

variable "external_members" {
  description = "service_accounts にない IAM のメンバー。キーは iam で使う名前"
  type        = map(string)
  default     = {}

  validation {
    condition     = length(setintersection(keys(var.external_members), keys(var.service_accounts))) == 0
    error_message = "external_members と service_accounts で同じキーは使えません。"
  }
}

variable "iam" {
  description = "付与するロール。メンバーの名前（service_accounts・external_members のキー）からロールの一覧への対応を、付与先ごとに書く"
  type = object({
    project           = optional(map(set(string)), {})
    artifact_registry = optional(map(set(string)), {})
    queue             = optional(map(set(string)), {})
    service           = optional(map(set(string)), {})
    jobs              = optional(map(map(set(string))), {})
    secrets           = optional(map(map(set(string))), {})
    service_accounts  = optional(map(map(set(string))), {})
  })
}
