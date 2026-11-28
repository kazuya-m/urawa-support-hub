# 環境セットアップガイド

urawa-support-hub（Google Cloud Run + Supabase）のローカル開発環境と本番環境のセットアップ手順です。

## 前提ツール

| ツール           | 用途                                              | 備考                                                                                                                                                                                         |
| ---------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deno             | ランタイム                                        | CI と Dockerfile は 2.4.5 に固定                                                                                                                                                             |
| Docker / Compose | ローカル開発環境（アプリ + Cloud Tasks Emulator） | `deno task dev` で使用                                                                                                                                                                       |
| Supabase CLI     | ローカル DB、マイグレーション                     | CI は 2.122.0 に固定。インストール方法は [Supabase CLI のドキュメント](https://supabase.com/docs/guides/local-development/cli/getting-started) を参照（`npm install -g` には対応していない） |
| Google Cloud CLI | 本番環境の初期設定・確認                          | ローカル開発だけなら不要                                                                                                                                                                     |

```bash
deno --version
supabase --version
gcloud --version
```

## ローカル開発

### 1. ローカル Supabase の起動

`supabase/config.toml` はリポジトリに含まれているため、`supabase init` は不要です。

```bash
deno task db:start   # supabase start
supabase status      # URL とキーを確認
```

| サービス | ポート |
| -------- | ------ |
| API      | 54321  |
| DB       | 54322  |
| Studio   | 54323  |

`supabase start` 時に `supabase/migrations/` のマイグレーションが適用されます。DB を作り直すときは `deno task db:reset` を使います。

### 2. 環境変数ファイル

| ファイル     | 読み込む側                                                                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.env`       | アプリ起動時に入口（`src/entrypoints/service/main.ts`・`src/entrypoints/job/*.ts`）が `@std/dotenv` で読み込む（`deno task dev:local`）。`scripts/` 配下のスクリプトも同様 |
| `.env.local` | `docker-compose.yml` の `env_file`（`deno task dev`）                                                                                                                      |

どちらも `.gitignore` で除外されています。テンプレートは `.env.example` です。

```bash
cp .env.example .env
cp .env.example .env.local
```

`docker-compose.yml` は `SUPABASE_URL=http://host.docker.internal:54321` と `CLOUD_TASKS_EMULATOR_HOST=cloud-tasks-emulator:8123` を上書きするため、`.env.local` でこの 2 つを設定する必要はありません。

アプリが読む環境変数:

| 変数                          | 必須 | 用途                                                                                  |
| ----------------------------- | ---- | ------------------------------------------------------------------------------------- |
| `SUPABASE_URL`                | ✅   | Supabase の URL                                                                       |
| `SUPABASE_SERVICE_ROLE_KEY`   | ✅   | Supabase のサービスロールキー（アプリは管理者クライアントで接続する）                 |
| `SUPABASE_ANON_KEY`           |      | テスト用クライアントで使用                                                            |
| `LINE_CHANNEL_ACCESS_TOKEN`   | ✅   | LINE Messaging API のチャンネルアクセストークン                                       |
| `GC_PROJECT_ID`               | ✅   | Cloud Tasks のプロジェクト ID                                                         |
| `CLOUD_TASKS_LOCATION`        |      | Cloud Tasks のロケーション。未設定時は `GCP_REGION`、それもなければ `asia-northeast1` |
| `CLOUD_TASKS_SERVICE_ACCOUNT` | ✅   | Cloud Tasks が通知エンドポイントを呼ぶときの OIDC トークン用サービスアカウント        |
| `CLOUD_RUN_NOTIFICATION_URL`  | ✅   | 通知送信エンドポイントの完全な URL（`https://<Cloud Run URL>/api/send-notification`） |
| `CLOUD_TASKS_EMULATOR_HOST`   |      | 設定すると Cloud Tasks Emulator に接続する（`NODE_ENV=production` のときは無視）      |
| `CLOUD_TASKS_DEBUG`           |      | `true` で Cloud Tasks のデバッグログを出力                                            |
| `NODE_ENV`                    |      | `production` で本番動作。本番は `Dockerfile` で設定済み                               |
| `PORT`                        |      | 待ち受けポート（既定 8080）                                                           |

キュー名は `notifications` でコードに固定されています（`src/config/app-config.ts`）。

**Cloud Tasks Emulator の制約**: `docker-compose.yml` のエミュレーターは起動時にキュー `projects/dev-project/locations/asia-northeast1/queues/notification-queue` を作成しますが、アプリは `GC_PROJECT_ID`・ロケーション・`notifications` からキューのパスを組み立てます。名前が一致しないため、そのままではエミュレーター上のキューにタスクを登録できません。

### 3. アプリケーションの起動

```bash
# Docker Compose（アプリ + Cloud Tasks Emulator、--watch 付き）
deno task dev
deno task dev:logs
deno task dev:down

# Docker を使わずに直接起動（Playwright を動かすための権限付き）
deno task dev:local
```

| サービス             | ポート |
| -------------------- | ------ |
| アプリケーション     | 8080   |
| Cloud Tasks Emulator | 8123   |

### 4. 動作確認

```bash
# ヘルスチェック（SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY の有無を確認）
curl http://localhost:8080/health

# 通知送信エンドポイント
curl -X POST 'http://localhost:8080/api/send-notification' \
  -H 'Content-Type: application/json' \
  -d '{"ticketId": "test-123", "notificationType": "day_before"}'
```

エンドポイント:

| メソッド | パス                     | 呼び出し元              |
| -------- | ------------------------ | ----------------------- |
| POST     | `/api/collect-tickets`   | Cloud Scheduler（毎日） |
| POST     | `/api/ticket-summary`    | Cloud Scheduler（毎月） |
| POST     | `/api/send-notification` | Cloud Tasks             |
| GET      | `/health`                | ヘルスチェック          |

動作確認用のスクリプトは `deno.json` の `demo:*`・`debug:*` タスクにあります。

### 5. テスト

```bash
# 全テスト（統合テストはローカル Supabase が必要）
deno test --allow-env --allow-net=127.0.0.1

# ユニットテストのみ
deno test src/

# 統合テストのみ
deno test tests/integration/ --allow-env --allow-net=127.0.0.1

# 型チェック・Lint・フォーマット確認
deno task pre-commit
```

## 本番環境

### 1. GCP リソースの初期作成（初回のみ）

以下は workflow では作成されないため、初回に手動で作成します。`GC_REGION` は GitHub Secrets と同じ値（例: `asia-northeast1`）を使います。

```bash
gcloud auth login
gcloud config set project YOUR_PROJECT_ID

# API の有効化
gcloud services enable \
  run.googleapis.com \
  cloudscheduler.googleapis.com \
  cloudtasks.googleapis.com \
  artifactregistry.googleapis.com \
  secretmanager.googleapis.com \
  iamcredentials.googleapis.com \
  sts.googleapis.com

# Artifact Registry リポジトリ（deploy.yml が push する先）
gcloud artifacts repositories create urawa-support-hub \
  --repository-format=docker \
  --location=GC_REGION

# Cloud Tasks キュー（名前はコードに固定）
gcloud tasks queues create notifications --location=GC_REGION \
  --min-backoff=20s --max-backoff=300s --max-doublings=4 \
  --max-attempts=6 --max-retry-duration=600s \
  --max-concurrent-dispatches=1

# Secret Manager（deploy.yml の --update-secrets が参照する名前）
# 値はコマンドラインに書かず、表示されない入力で渡す（シェルの履歴に残さないため）。実行後に値を貼り付けて Enter
read -rs VALUE && printf '%s' "$VALUE" | gcloud secrets create SUPABASE_SERVICE_ROLE_KEY --data-file=- && unset VALUE
read -rs VALUE && printf '%s' "$VALUE" | gcloud secrets create LINE_CHANNEL_ACCESS_TOKEN --data-file=- && unset VALUE
```

Cloud Tasks のキューは、タスクの実行先（`/api/send-notification`）が 2xx 以外を返すとリトライします。送信処理は再試行してよい失敗だけを 500 にします（503・429 はキュー全体の配信を絞る合図として扱われるため使わない）。

| 状況                                                                                 | 応答 | 通知記録                                   |
| ------------------------------------------------------------------------------------ | ---- | ------------------------------------------ |
| 送信した（LINE が 200、または Retry-Key 受理済みの 409）                             | 200  | `sent`                                     |
| 送信済み・チケットなし・送信時刻と合わない・販売開始を過ぎた                         | 200  | 変更しない                                 |
| LINE が 409 以外の 4xx（400、月間上限の 429 など）                                   | 200  | `failed`（再試行しない）                   |
| LINE が 5xx・タイムアウト                                                            | 500  | `failed`（再試行で再確保）                 |
| 他の実行が送信中（`sending`）                                                        | 500  | 変更しない                                 |
| DB の読み書きの失敗                                                                  | 500  | 変更しない                                 |
| payload が不正（`ticketId` がない、未知の通知タイプ、日時でない `notificationTime`） | 400  | 変更しない（キューの上限まで再試行される） |

同じ通知（チケット・通知タイプ・送信時刻）は DB の一意キーで 1 行に確保してから送り、LINE には `X-Line-Retry-Key`（確保した行の id）を付けます。再試行や重複したタスクで同じ通知が届いても、LINE への送信は重複しません。

キューの再試行設定と理由:

| 設定                          | 値              | 理由                                                                                                                                                   |
| ----------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--min-backoff`               | `20s`           | Cloud Run は `--max-instances 1 --concurrency 1` なので、収集（最大 300 秒）や月次サマリーと重なると 429 になる。既定の 0.1 秒では数秒で試行を使い切る |
| `--max-backoff`               | `300s`          | 再試行は最初の試行から 20・60・140・300・600 秒後。最後の再試行が 10 分で、収集の実行時間（最大 300 秒）を越えられる                                   |
| `--max-doublings`             | `4`             | 20 秒から倍化し、4 回目（320 秒）で上限の 300 秒に達する                                                                                               |
| `--max-retry-duration`        | `600s`（10 分） | 通知ごとの再試行の締め切り。前日通知でも 20:10 で止まり、日付をまたいで届かない。LINE の Retry-Key の管理期間（24 時間）にも収まる                     |
| `--max-attempts`              | `6`             | 初回と再試行 5 回。Cloud Tasks は経過時間と試行回数の両方が上限に達したときに止めるので、5 回目の再試行（600 秒後）で両方が同時に上限になる値にした    |
| `--max-concurrent-dispatches` | `1`             | Cloud Run は同時に 1 リクエストしか処理しないので、同時刻のタスクを同時に送ると 429 になる。1 件ずつ配信する                                           |

既存のキューに適用する場合:

```bash
gcloud tasks queues update notifications --location=GC_REGION \
  --min-backoff=20s --max-backoff=300s --max-doublings=4 \
  --max-attempts=6 --max-retry-duration=600s \
  --max-concurrent-dispatches=1
gcloud tasks queues describe notifications --location=GC_REGION
```

Secret Manager に登録する値と、Cloud Run に設定する `SUPABASE_URL` の取得元:

| 値                          | 取得元                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| `SUPABASE_URL`              | Supabase ダッシュボードの **Settings** → **API** の Project URL                             |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase ダッシュボードの **Settings** → **API** の service_role key                        |
| `LINE_CHANNEL_ACCESS_TOKEN` | LINE Developers コンソールのチャンネル → **Messaging API** タブのチャンネルアクセストークン |

サービスアカウントと必要な権限は [GCP サービスアカウント権限](security/gcp-service-account-permissions.md)、GitHub Actions からの認証（Workload Identity Federation）と GitHub Secrets は [GitHub Secrets設定](github-secrets-setup.md) を参照してください。

### 2. Cloud Run

`main` への push で `.github/workflows/deploy.yml` が実行され、イメージを Artifact Registry に push して、同じイメージからサービス 1 つとジョブ 2 つをデプロイします。手動実行は Actions の「Deploy to Cloud Run」から行います。

| 種類     | 名前                | 入口                                    | 役割                                      |
| -------- | ------------------- | --------------------------------------- | ----------------------------------------- |
| サービス | `urawa-support-hub` | `src/entrypoints/service/main.ts`       | 通知送信（Cloud Tasks から呼ばれる HTTP） |
| ジョブ   | `collect-tickets`   | `src/entrypoints/job/collectTickets.ts` | チケットの収集と通知タスクの登録          |
| ジョブ   | `send-summary`      | `src/entrypoints/job/sendSummary.ts`    | 月次サマリーの送信                        |

#### サービスの設定（`deploy.yml`）

| 項目               | 値                                                                      |
| ------------------ | ----------------------------------------------------------------------- |
| メモリ             | 2Gi                                                                     |
| タイムアウト       | 300 秒                                                                  |
| インスタンス数     | 0〜1                                                                    |
| 同時実行数         | 1                                                                       |
| 認証               | `--no-allow-unauthenticated`（呼び出しには `roles/run.invoker` が必要） |
| サービスアカウント | `GC_SA_CLOUD_RUN`                                                       |
| Secret Manager     | `SUPABASE_SERVICE_ROLE_KEY`、`LINE_CHANNEL_ACCESS_TOKEN`                |

#### ジョブの設定（`deploy.yml`）

ジョブは Dockerfile の CMD を `--args` で上書きして、`src/entrypoints/job/` の入口を起動します。処理が成功すると終了コード 0、失敗すると 1 で終わります。

| 項目                      | `collect-tickets`                                                                                                                                    | `send-summary`                                              |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| メモリ                    | 2Gi                                                                                                                                                  | 512Mi                                                       |
| タスクのタイムアウト      | 600 秒                                                                                                                                               | 120 秒                                                      |
| 再試行（`--max-retries`） | 2                                                                                                                                                    | 0                                                           |
| `deno run` の権限         | `--allow-net`・`--allow-env`・`--allow-read`・`--allow-write`・`--allow-run`・`--allow-sys`（Playwright 用に `--allow-run`・`--allow-write` を含む） | `--allow-net`・`--allow-env`・`--allow-read`・`--allow-sys` |
| サービスアカウント        | `GC_SA_CLOUD_RUN`                                                                                                                                    | `GC_SA_CLOUD_RUN`                                           |
| Secret Manager            | `SUPABASE_SERVICE_ROLE_KEY`                                                                                                                          | `SUPABASE_SERVICE_ROLE_KEY`、`LINE_CHANNEL_ACCESS_TOKEN`    |

再試行の回数の理由:

- `collect-tickets`: 収集は再実行しても結果が変わらない（チケットは upsert、通知タスクは同名のタスクを成功扱いにする）。通知タスクの登録が 1 件でも失敗すると終了コード 1 になるので、再試行で登録し直す。ジョブの再試行は間隔を空けずに始まるため、回数は 2 にしている
- `send-summary`: 再実行すると LINE に同じサマリーが重複して送られうるため、再試行しない。失敗したときは原因を直してから手動で実行する（下記）

#### 環境変数（初回のみ）

`deploy.yml` はシークレット以外の環境変数を設定しません。初回デプロイ後に、サービスとジョブへ直接設定します（以降のデプロイでも保持されます）。

```bash
gcloud run services update urawa-support-hub \
  --region=GC_REGION \
  --update-env-vars="SUPABASE_URL=https://xxxxx.supabase.co,GC_PROJECT_ID=YOUR_PROJECT_ID,CLOUD_TASKS_SERVICE_ACCOUNT=SA_EMAIL,CLOUD_RUN_NOTIFICATION_URL=https://<Cloud Run URL>/api/send-notification"

gcloud run jobs update collect-tickets \
  --region=GC_REGION \
  --update-env-vars="SUPABASE_URL=https://xxxxx.supabase.co,GC_PROJECT_ID=YOUR_PROJECT_ID,CLOUD_TASKS_SERVICE_ACCOUNT=SA_EMAIL,CLOUD_RUN_NOTIFICATION_URL=https://<Cloud Run URL>/api/send-notification"

gcloud run jobs update send-summary \
  --region=GC_REGION \
  --update-env-vars="SUPABASE_URL=https://xxxxx.supabase.co"
```

| 変数                          | サービス  | `collect-tickets` | `send-summary` |
| ----------------------------- | --------- | ----------------- | -------------- |
| `SUPABASE_URL`                | ✅        | ✅                | ✅             |
| `GC_PROJECT_ID`               | ※         | ✅                |                |
| `CLOUD_TASKS_SERVICE_ACCOUNT` | ※         | ✅                |                |
| `CLOUD_RUN_NOTIFICATION_URL`  | ※         | ✅                |                |
| `CLOUD_TASKS_LOCATION`        | ※（任意） | 任意              |                |
| `GCP_REGION`                  | ※（任意） | 任意              |                |

※ サービスに収集のエンドポイント（`/api/collect-tickets`）が残っている間だけ使う。Cloud Tasks のロケーションは `CLOUD_TASKS_LOCATION`、なければ `GCP_REGION`、どちらもなければ `asia-northeast1` になるので、サービスでどちらかを設定している場合はジョブにも同じものを設定する。

サービスの値をすでに設定している場合は、ジョブの値をサービスと照合します（値が表示されるので、共有する画面やログには貼らない）。

```bash
gcloud run services describe urawa-support-hub --region=GC_REGION \
  --format='yaml(spec.template.spec.containers[0].env)'
gcloud run jobs describe collect-tickets --region=GC_REGION \
  --format='yaml(spec.template.spec.template.spec.containers[0].env)'
```

`NODE_ENV=production` と `PORT=8080` は `Dockerfile` で設定されています。

#### ジョブの手動実行と確認

```bash
# 収集（何度実行してもよい）
gcloud run jobs execute collect-tickets --region=GC_REGION --wait

# 月次サマリー（実行すると LINE の友だち全員に送信される）
gcloud run jobs execute send-summary --region=GC_REGION --wait

# 実行の一覧と成否
gcloud run jobs executions list --job=collect-tickets --region=GC_REGION --limit=5

# ログ
gcloud logging read 'resource.type=cloud_run_job AND resource.labels.job_name=collect-tickets' --limit=20
```

`send-summary` は、設定の誤り（環境変数・Secret・DB への接続）があると LINE に送る前に失敗します。その場合は原因を直してから `gcloud run jobs execute send-summary` で送り直せます。

### 3. データベース

`main` への push で `supabase/migrations/**` に変更があると、`.github/workflows/migrate-database.yml` がマイグレーションを適用します。手動実行は Actions の「Migrate Supabase Database」から行い、`dry_run`（適用状況の確認のみ）と `include_seed` を指定できます。

ローカルから適用する場合:

```bash
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

### 4. Cloud Scheduler

ジョブの設定は `infrastructure/scheduler/config.yaml` にあり、`main` への push で `infrastructure/scheduler/**` か `.github/workflows/deploy-scheduler.yml` に変更があると、`deploy-scheduler.yml` がジョブを作成・更新します。

| ジョブ                    | スケジュール（Asia/Tokyo）      | エンドポイント         | 期限   |
| ------------------------- | ------------------------------- | ---------------------- | ------ |
| `daily-ticket-collection` | `0 5 * * *`（毎日 05:00）       | `/api/collect-tickets` | 300 秒 |
| `monthly-ticket-summary`  | `0 20 1 * *`（毎月 1 日 20:00） | `/api/ticket-summary`  | 120 秒 |

どちらも POST、リトライ 3 回、`GC_SA_SCHEDULER` の OIDC トークンで Cloud Run を呼び出します。

#### 事前準備

- スケジューラー用サービスアカウントを作成し、Cloud Run サービスに `roles/run.invoker` を付与する（[GCP サービスアカウント権限](security/gcp-service-account-permissions.md)）
- GitHub Secrets に `GC_SA_SCHEDULER` と `CLOUD_RUN_URL` を登録する

#### 手動でジョブを作成する場合

```bash
gcloud scheduler jobs create http daily-ticket-collection \
  --location=GC_REGION \
  --schedule="0 5 * * *" \
  --time-zone="Asia/Tokyo" \
  --uri="${CLOUD_RUN_URL}/api/collect-tickets" \
  --http-method=POST \
  --headers="Content-Type=application/json" \
  --message-body='{"source":"cloud-scheduler"}' \
  --attempt-deadline="300s" \
  --max-retry-attempts=3 \
  --min-backoff=30s \
  --max-backoff=300s \
  --oidc-service-account-email="${GC_SA_SCHEDULER}" \
  --oidc-token-audience="${CLOUD_RUN_URL}"
```

#### 通知タイミングの設定を変えたとき

`NOTIFICATION_TIMING_CONFIG`（`src/domain/config/NotificationConfig.ts`）を変えると、登録済みのタスクは送信時刻が合わずに送られません。デプロイの後に収集を手動で実行し、新しい時刻のタスクを登録します（翌朝の収集を待つと、その間の通知が失われることがあります）。

```bash
gcloud scheduler jobs run daily-ticket-collection --location=GC_REGION
```

#### 確認

```bash
gcloud scheduler jobs describe daily-ticket-collection --location=GC_REGION
gcloud scheduler jobs run daily-ticket-collection --location=GC_REGION
gcloud logging read 'resource.type=cloud_scheduler_job' --limit=5
```

## トラブルシューティング

**Supabase に接続できない**

```bash
supabase status
deno task db:restart
```

Docker Compose から接続する場合は、`SUPABASE_URL` が `host.docker.internal:54321` になっていることを確認します（`docker-compose.yml` で設定済み）。

**通知タスクが作成されない**

- 収集処理は 48 時間以内に送る通知だけを登録する。それより先の通知は、範囲に入った日の収集で登録される
- `CLOUD_RUN_NOTIFICATION_URL` が未設定だと、通知の登録が失敗して収集が 500 になる（48 時間以内に送る通知がない日は登録しないので、200 のまま気づかない）
- 本番では `notifications` キューが `CLOUD_TASKS_LOCATION`（または `GCP_REGION`、既定 `asia-northeast1`）に存在するか確認する
- Cloud Run のサービスアカウントが `CLOUD_TASKS_SERVICE_ACCOUNT` として振る舞える（`iam.serviceAccounts.actAs`）か確認する

**Google Cloud の認証**

```bash
gcloud auth list
gcloud auth login
```

## 関連ドキュメント

- [GitHub Secrets設定](github-secrets-setup.md)
- [セキュリティドキュメント](security/)
- [技術選定](tech-selection.md)
- [要件定義](requirements.md)
- [システムアーキテクチャ](system-architecture.md)（コードの移行中（#204）のため、現在のコードと異なる記述を含む）
