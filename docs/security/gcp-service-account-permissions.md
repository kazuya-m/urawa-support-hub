# GCP サービスアカウント最小権限設定

urawa-support-hub が使う GCP サービスアカウントと、それぞれに必要な最小権限です。権限は `.github/workflows/*.yml` とアプリケーションコードが行う操作から導いたもので、本番プロジェクトの IAM 設定と照合したものではありません。設定を変更するときは `gcloud projects get-iam-policy` などで現状を確認してください。

## サービスアカウント一覧

| 用途                       | 参照箇所                                                          | 主な操作                                                                          |
| -------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| CI/CD                      | GitHub Secret `GC_SA_CICD`                                        | イメージの push・削除、Cloud Run サービス・ジョブのデプロイ、Scheduler ジョブ更新 |
| Cloud Run サービス・ジョブ | GitHub Secret `GC_SA_CLOUD_RUN`                                   | Cloud Tasks へのタスク登録（収集ジョブ）、Secret Manager の読み取り               |
| Cloud Scheduler            | GitHub Secret `GC_SA_SCHEDULER`                                   | Cloud Run ジョブの実行（Cloud Run Admin API を OAuth で呼ぶ）                     |
| Cloud Tasks の呼び出し元   | ジョブ `collect-tickets` の環境変数 `CLOUD_TASKS_SERVICE_ACCOUNT` | `/api/send-notification` の呼び出し（OIDC）                                       |

Cloud Tasks の呼び出し元には、Cloud Run サービスのサービスアカウントを兼用してもかまいません。その場合は下記の両方の権限を付与します。

## 必要な権限

### 1. CI/CD（`GC_SA_CICD`）

GitHub Actions から Workload Identity Federation で利用します。

| 操作                                          | ロール                                                       | スコープ                                                         |
| --------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------- |
| イメージの push と古いイメージの削除          | `roles/artifactregistry.repoAdmin`（push のみなら `writer`） | リポジトリ `urawa-support-hub`                                   |
| Cloud Run サービス・ジョブのデプロイ          | `roles/run.developer`                                        | プロジェクト（初回デプロイ前はサービス・ジョブが存在しないため） |
| デプロイ時にサービス・ジョブの SA を指定      | `roles/iam.serviceAccountUser`                               | `GC_SA_CLOUD_RUN`                                                |
| Scheduler ジョブの作成・更新                  | `roles/cloudscheduler.admin`                                 | プロジェクト                                                     |
| ジョブの IAM の確認（`deploy-scheduler.yml`） | `roles/run.developer`（`run.jobs.getIamPolicy` を含む）      | プロジェクト                                                     |
| Scheduler ジョブに OAuth 用 SA を指定         | `roles/iam.serviceAccountUser`                               | `GC_SA_SCHEDULER`                                                |
| Workload Identity Federation での借用         | `roles/iam.workloadIdentityUser`                             | `GC_SA_CICD` に対し、このリポジトリの principalSet へ付与        |

### 2. Cloud Run サービス・ジョブ（`GC_SA_CLOUD_RUN`）

サービス `urawa-support-hub` と、ジョブ `collect-tickets`・`send-summary` は同じサービスアカウントで動きます。

| 操作                                                                          | ロール                               | スコープ                                           |
| ----------------------------------------------------------------------------- | ------------------------------------ | -------------------------------------------------- |
| 通知タスクの登録                                                              | `roles/cloudtasks.enqueuer`          | キュー `notifications`                             |
| OIDC トークン付きタスクの登録（`CLOUD_TASKS_SERVICE_ACCOUNT` として振る舞う） | `roles/iam.serviceAccountUser`       | `CLOUD_TASKS_SERVICE_ACCOUNT` のサービスアカウント |
| `SUPABASE_SERVICE_ROLE_KEY`・`LINE_CHANNEL_ACCESS_TOKEN` の読み取り           | `roles/secretmanager.secretAccessor` | 該当する 2 つのシークレット                        |

**不要**:

- `roles/run.invoker`: Cloud Run サービス自身は他のサービスを呼び出さない（呼び出すのは Cloud Tasks）
- `storage.*`: データは Supabase PostgreSQL に保存し、Cloud Storage は使わない

### 3. Cloud Scheduler（`GC_SA_SCHEDULER`）

| 操作                                     | ロール              | スコープ                                 |
| ---------------------------------------- | ------------------- | ---------------------------------------- |
| Cloud Run ジョブの実行（`run.jobs.run`） | `roles/run.invoker` | ジョブ `collect-tickets`・`send-summary` |

ジョブを実行する呼び出し元に、ジョブのサービスアカウント（`GC_SA_CLOUD_RUN`）への `iam.serviceAccounts.actAs` は不要です（実行時に設定を上書きしないため）。

HTTP エンドポイントの呼び出しからジョブの実行に切り替える前（#250）は、サービス `urawa-support-hub` の `roles/run.invoker` も使っていました。切り替えの後、サービスから `/api/collect-tickets`・`/api/ticket-summary` を削除し、ジョブでの月次サマリーが 1 回成功してから、次の両方を確かめて外します。

- `CLOUD_TASKS_SERVICE_ACCOUNT`（Cloud Tasks の呼び出し元）が `GC_SA_SCHEDULER` と別のサービスアカウントである（同じなら、外すと通知の送信が 403 になる）
- 外した後は、Scheduler をサービスの呼び出しに戻すロールバックができなくなる

```bash
gcloud run jobs describe collect-tickets --region=REGION \
  --format='yaml(spec.template.spec.template.spec.containers[0].env)' | grep -A1 CLOUD_TASKS_SERVICE_ACCOUNT

gcloud run services remove-iam-policy-binding urawa-support-hub \
  --region=REGION \
  --member="serviceAccount:${SCHEDULER_SA}" \
  --role="roles/run.invoker"
```

### 4. Cloud Tasks の呼び出し元（`CLOUD_TASKS_SERVICE_ACCOUNT`）

| 操作                                        | ロール              | スコープ                     |
| ------------------------------------------- | ------------------- | ---------------------------- |
| `/api/send-notification` の呼び出し（OIDC） | `roles/run.invoker` | サービス `urawa-support-hub` |

Cloud Run は `--no-allow-unauthenticated` でデプロイされるため、`roles/run.invoker` のない呼び出しは拒否されます。

## 設定コマンド

`PROJECT_ID`・`REGION`・`RUN_SA_NAME`・`SCHEDULER_SA_NAME` は環境に合わせて置き換えます。

```bash
# サービスアカウントの作成
gcloud iam service-accounts create RUN_SA_NAME --display-name="Cloud Run service"
gcloud iam service-accounts create SCHEDULER_SA_NAME --display-name="Cloud Scheduler"

CLOUD_RUN_SA=RUN_SA_NAME@PROJECT_ID.iam.gserviceaccount.com
SCHEDULER_SA=SCHEDULER_SA_NAME@PROJECT_ID.iam.gserviceaccount.com

# Cloud Run サービス: Cloud Tasks への登録
gcloud tasks queues add-iam-policy-binding notifications \
  --location=REGION \
  --member="serviceAccount:${CLOUD_RUN_SA}" \
  --role="roles/cloudtasks.enqueuer"

# Cloud Run サービス: Secret Manager の読み取り
for secret in SUPABASE_SERVICE_ROLE_KEY LINE_CHANNEL_ACCESS_TOKEN; do
  gcloud secrets add-iam-policy-binding "$secret" \
    --member="serviceAccount:${CLOUD_RUN_SA}" \
    --role="roles/secretmanager.secretAccessor"
done

# Cloud Run サービスを CLOUD_TASKS_SERVICE_ACCOUNT として兼用する場合
gcloud iam service-accounts add-iam-policy-binding "${CLOUD_RUN_SA}" \
  --member="serviceAccount:${CLOUD_RUN_SA}" \
  --role="roles/iam.serviceAccountUser"

# Cloud Run サービスの呼び出し権限（Cloud Tasks の呼び出し元）
gcloud run services add-iam-policy-binding urawa-support-hub \
  --region=REGION \
  --member="serviceAccount:${CLOUD_RUN_SA}" \
  --role="roles/run.invoker"

# Cloud Run ジョブの実行権限（Scheduler）
for job in collect-tickets send-summary; do
  gcloud run jobs add-iam-policy-binding "$job" \
    --region=REGION \
    --member="serviceAccount:${SCHEDULER_SA}" \
    --role="roles/run.invoker"
done
```

## セキュリティベストプラクティス

### 1. 最小権限の原則

- 各サービスアカウントには上記の権限のみを付与する
- `roles/run.invoker` はプロジェクト全体ではなく、サービス `urawa-support-hub` と各ジョブに付与する
- `roles/editor` や `roles/owner` などの広い権限を付与しない

### 2. キーを発行しない

- GitHub Actions は Workload Identity Federation、Cloud Run はアタッチしたサービスアカウントで認証するため、サービスアカウントキー（JSON）は発行しない
- 組織ポリシーでキー作成を禁止できる場合は禁止する

### 3. 監視と見直し

- Cloud Audit Logs でサービスアカウントの使用状況を確認する
- IAM Recommender が提示する未使用権限を定期的に削除する
- 権限を変更したらこのドキュメントを更新する
