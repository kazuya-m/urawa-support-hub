# 環境セットアップガイド

urawa-support-hub（Google Cloud Run + Supabase）のローカル開発環境と本番環境のセットアップ手順です。

## 前提ツール

| ツール           | 用途                          | 備考                                                                                                                                                                                         |
| ---------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deno             | ランタイム                    | CI と Dockerfile は 2.4.5 に固定                                                                                                                                                             |
| Docker / Compose | ローカル開発環境（アプリ）    | `deno task dev` で使用                                                                                                                                                                       |
| Supabase CLI     | ローカル DB、マイグレーション | CI は 2.122.0 に固定。インストール方法は [Supabase CLI のドキュメント](https://supabase.com/docs/guides/local-development/cli/getting-started) を参照（`npm install -g` には対応していない） |
| Google Cloud CLI | 本番環境の初期設定・確認      | ローカル開発だけなら不要                                                                                                                                                                     |
| Terraform        | 本番の GCP リソースの管理     | 版は `infrastructure/terraform/.terraform-version` を参照。ローカル開発だけなら不要                                                                                                          |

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

手元の環境変数は `.env` に書きます。`.env` は**ローカル専用**で、ローカルの Supabase だけを指します。本番の値（本番の Supabase の URL・キー、LINE のトークン、GCP の値、Cloud Run の URL）は書きません。

```bash
cp .env.example .env
```

- `.env.example` には、ローカルの Supabase の URL と、Supabase CLI の既定のサービスロールキー（`tests/utils/test-supabase.ts` と同じ値）が入っています。`supabase status -o env` の `SERVICE_ROLE_KEY` と違う場合は、その値に書き換えます
- `.env` は、ジョブとサービスの入口（`src/entrypoints/`）が `@std/dotenv` で読み込みます。シェルの環境変数が優先されます。`deno task demo:verify-send` も読みます（読み方は下の「通知の送信を LINE のテスト用チャネルで確かめる」）
- `deno task dev`（Docker Compose）も同じ `.env` を `env_file` で読みます。`SUPABASE_URL` は `docker-compose.yml` が `http://host.docker.internal:54321` に、`CLOUD_RUN_JOB` は空に上書きします
- `.env` は `.gitignore`・`.dockerignore` で除外され、コミットにもイメージにも入りません。テストは `.env` を読みません（`deno task test` などに渡す値は下の「5. テスト」）

本番の値は手元に置かず（例外は、Terraform を実行する人の `terraform.tfvars.json`。[5. Terraform](#5-terraform)）、次の場所にあります。本番の確認は `gcloud`・Cloud Console・Supabase のダッシュボードで行います。

| 値                                                         | 置き場所                                                                            |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 秘密の値（Supabase のサービスロールキー、LINE のトークン） | Secret Manager（[2. Cloud Run](#2-cloud-run)）                                      |
| 秘密でない値（`SUPABASE_URL`・Cloud Tasks の設定）         | Cloud Run のサービス・ジョブの環境変数（[環境変数（初回のみ）](#環境変数初回のみ)） |
| CI・デプロイ用の値                                         | GitHub Secrets（[GitHub Secrets設定](github-secrets-setup.md)）                     |

アプリが読む環境変数:

| 変数                          | `.env` に書くか | 用途                                                                                                                                                            |
| ----------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SUPABASE_URL`                | 書く            | Supabase の URL（手元ではローカルの Supabase）                                                                                                                  |
| `SUPABASE_SERVICE_ROLE_KEY`   | 書く            | Supabase のサービスロールキー（アプリは管理者クライアントで接続する）                                                                                           |
| `NODE_ENV`                    | 書く            | `production` で本番動作。本番は `Dockerfile` で設定済み                                                                                                         |
| `PORT`                        | 任意            | 待ち受けポート（既定 8080）                                                                                                                                     |
| `LINE_CHANNEL_ACCESS_TOKEN`   | 書かない        | LINE Messaging API のチャンネルアクセストークン。手元では LINE のテスト用チャネルのものを、シェルから 1 回の実行だけに渡す（下の「3. アプリケーションの起動」） |
| `GC_PROJECT_ID`               | 書かない ※      | Cloud Tasks のプロジェクト ID                                                                                                                                   |
| `CLOUD_TASKS_LOCATION`        | 書かない ※      | Cloud Tasks のロケーション。未設定時は `GCP_REGION`、それもなければ `asia-northeast1`                                                                           |
| `CLOUD_TASKS_SERVICE_ACCOUNT` | 書かない ※      | Cloud Tasks が通知エンドポイントを呼ぶときの OIDC トークン用サービスアカウント                                                                                  |
| `CLOUD_RUN_NOTIFICATION_URL`  | 書かない ※      | 通知送信エンドポイントの完全な URL（`https://<Cloud Run URL>/api/send-notification`）                                                                           |
| `CLOUD_TASKS_DEBUG`           | 書かない ※      | `true` で Cloud Tasks のデバッグログを出力                                                                                                                      |
| `CLOUD_RUN_JOB` など          | 書かない        | Cloud Run の実行環境が設定する。`CLOUD_RUN_JOB` を `.env` に書くとジョブは終了する                                                                              |

※ Cloud Run の `collect-tickets` ジョブでだけ読む（`CLOUD_RUN_JOB` があるときだけ）。手元では Cloud Tasks に登録しないので使わない。

キュー名は `notifications` でコードに固定されています（`src/config/app-config.ts`）。

### 3. アプリケーションの起動

```bash
# Docker Compose（アプリ、--watch 付き）
deno task dev
deno task dev:logs
deno task dev:down

# Docker を使わずに直接起動（通知送信のサービス）
deno task dev:local

# ジョブを直接実行する（接続先は下記）
deno task job:collect-tickets
deno task job:send-summary
```

#### 手元でジョブを動かすときの接続先

ジョブの入口は、Cloud Run のジョブの実行環境が設定する `CLOUD_RUN_JOB` で、本番か手元かを判定します（判定は `src/config/app-config.ts` と `src/config/local-run-guard.ts`）。`NODE_ENV` は `Dockerfile` で `production` に固定されており、イメージを手元で動かした場合と区別できないため使いません。

`CLOUD_RUN_JOB` がない手元では、次のようにして本番に書き込む・送ることを防ぎます。

- `SUPABASE_URL` がローカル（`http://127.0.0.1`・`http://localhost`）でなければ、何もせずに終了コード 1 で終わります。ログは `Job <ジョブ名> refused` です。`.env` やシェルが本番を指していても、本番の DB には書き込みません
- `deno.json` の `job:*` タスクは、Deno の権限でネットワークをローカル（`send-summary` は LINE の API も）に限り、`--no-prompt` で権限を聞かずに失敗させます。スクレイピング対象のサイトへの接続は、Playwright が起動する Chromium（子プロセス）が行うので、この制限を受けません
- 収集は Cloud Tasks に通知タスクを登録しません。登録しなかった実行では、`Notification scheduler is not configured; notifications are not scheduled` の warning を 1 回出し、`Notifications scheduled (...)` のログに `not scheduled` の件数を出します。収集は成功として終わります
- 月次サマリーは、送る前に送信先の LINE チャネルの表示名と ID を表示し、確認を求めます。確認しなければ送りません。端末から実行していないときも送りません
- `CLOUD_RUN_JOB` を `.env` やシェルで設定しないでください。`.env` に書いた場合は終了します。シェルで設定した場合は本番と判定し、URL の検査も LINE の確認もせずに実行します。`deno task` から実行していればネットワークの制限で本番の DB には届きませんが、月次サマリーは `LINE_CHANNEL_ACCESS_TOKEN` のチャネルに確認なしで送ります
- ジョブは Docker Compose のコンテナの中では止まります。コンテナの `SUPABASE_URL` は `http://host.docker.internal:54321` で、ローカルと判定しないためです

月次サマリーを LINE のテスト用チャネルで確かめるときは、トークンをファイルに書かず、シェルから 1 回の実行だけに渡します。

```fish
# fish
begin
  read --local --export --silent --prompt-str 'token: ' LINE_CHANNEL_ACCESS_TOKEN
  deno task job:send-summary
end
```

```bash
# bash / zsh
printf 'token: '; read -rs LINE_CHANNEL_ACCESS_TOKEN; echo
export LINE_CHANNEL_ACCESS_TOKEN
deno task job:send-summary
unset LINE_CHANNEL_ACCESS_TOKEN
```

| サービス         | ポート |
| ---------------- | ------ |
| アプリケーション | 8080   |

### 4. 動作確認

```bash
# ヘルスチェック（SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY の有無を確認）
curl http://localhost:8080/health
```

通知送信エンドポイントは、下の「通知の送信を LINE のテスト用チャネルで確かめる」の `deno task demo:verify-send` で確かめます。

エンドポイント（収集と月次サマリーは HTTP ではなくジョブで実行する。[2. Cloud Run](#2-cloud-run)）:

| メソッド | パス                     | 呼び出し元     |
| -------- | ------------------------ | -------------- |
| POST     | `/api/send-notification` | Cloud Tasks    |
| GET      | `/health`                | ヘルスチェック |

動作確認用のスクリプト（`scripts/demo/`）:

| タスク             | 内容                                                                                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `demo:verify-send` | 通知の送信をローカルの Supabase と LINE のテスト用チャネルで確かめる（下記）                                                                             |
| `demo:scraping`    | 実サイトからチケットを収集して表示し、結果の JSON を一時ファイルに書く。DB・LINE・Cloud Tasks には接続しない。実サイトに負荷をかけるので頻繁に実行しない |

#### 通知の送信を LINE のテスト用チャネルで確かめる

`deno task demo:verify-send`（`scripts/demo/verify-notification-send.ts`）は、ローカルの Supabase にテスト用チケットを 1 件入れてサービスを起動し、Cloud Tasks と同じ `POST /api/send-notification` を 2 回送ります。終わるとチケットを削除し、サービスを止めます。Cloud Tasks への登録は確かめません。オプションは `deno task demo:verify-send --help` で表示します。

- 必要なもの: ローカル Supabase（migration 適用済み）、LINE のテスト用チャネル（友だちが自分だけ）のチャネルアクセストークン
- `SUPABASE_URL`・`SUPABASE_SERVICE_ROLE_KEY` はシェルの環境変数から、なければ `.env` から読みます。2 つは同じ出どころにそろえます。`.env.example` から作った `.env` なら、そのまま使えます。URL がローカルでなければ、何もせずに終了します。スクリプトとサービスの Deno の権限も、ネットワークをローカルと LINE の API に限っています
- トークンは `LINE_TEST_CHANNEL_ACCESS_TOKEN` でシェルから渡します。ファイルには書きません。`LINE_CHANNEL_ACCESS_TOKEN` と同じ値なら終了します
- 送信前にチャネルの表示名と ID を表示し、確認を求めます。本番のチャネルでないことをここで確かめます

```fish
# fish
begin
  read --local --export --silent --prompt-str 'token: ' LINE_TEST_CHANNEL_ACCESS_TOKEN
  deno task demo:verify-send
end
```

```bash
# bash / zsh
printf 'token: '; read -rs LINE_TEST_CHANNEL_ACCESS_TOKEN; echo
export LINE_TEST_CHANNEL_ACCESS_TOKEN
deno task demo:verify-send
unset LINE_TEST_CHANNEL_ACCESS_TOKEN
```

- 期待する結果: 結果の一覧がすべて `OK` で、テスト用チャネルに通知が 1 通だけ届く
- サービスは実行中だけ、すべてのインターフェースで待ち受けます
- 途中で落ちてテスト用チケットが残ったときは `deno task demo:verify-send cleanup` で削除します

### 5. テスト

```bash
# 全テスト（統合テストはローカル Supabase が必要。テストは .env を読まず、
# SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY・SUPABASE_ANON_KEY がなければ Supabase CLI の既定の値を使う）
deno test --allow-env --allow-net=127.0.0.1

# ユニットテストのみ
deno task test:unit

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
  iam.googleapis.com \
  iamcredentials.googleapis.com \
  sts.googleapis.com \
  cloudresourcemanager.googleapis.com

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

| 設定                          | 値              | 理由                                                                                                                                                |
| ----------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--min-backoff`               | `20s`           | 既定の 0.1 秒では、LINE や DB の一時的な障害のときに数秒で試行を使い切る                                                                            |
| `--max-backoff`               | `300s`          | 再試行は最初の試行から 20・60・140・300・600 秒後になる                                                                                             |
| `--max-doublings`             | `4`             | 20 秒から倍化し、4 回目（320 秒）で上限の 300 秒に達する                                                                                            |
| `--max-retry-duration`        | `600s`（10 分） | 通知ごとの再試行の締め切り。前日通知でも 20:10 で止まり、日付をまたいで届かない。LINE の Retry-Key の管理期間（24 時間）にも収まる                  |
| `--max-attempts`              | `6`             | 初回と再試行 5 回。Cloud Tasks は経過時間と試行回数の両方が上限に達したときに止めるので、5 回目の再試行（600 秒後）で両方が同時に上限になる値にした |
| `--max-concurrent-dispatches` | `1`             | Cloud Run は同時に 1 リクエストしか処理しないので、同時刻のタスクを同時に送ると 429 になる。1 件ずつ配信する                                        |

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

#### Artifact Registry のクリーンアップポリシー

古いイメージの削除は、`deploy.yml` ではなく Artifact Registry のクリーンアップポリシーが行います。定義は `infrastructure/artifact-registry/cleanup-policy.json` です。CI では適用されないので、リポジトリを作ったときと、ファイルを変えたときに、リポジトリ直下で次を実行します。

```bash
gcloud artifacts repositories set-cleanup-policies urawa-support-hub \
  --location=GC_REGION \
  --policy=infrastructure/artifact-registry/cleanup-policy.json \
  --no-dry-run
gcloud artifacts repositories list-cleanup-policies urawa-support-hub --location=GC_REGION
```

- 1 回のビルドで、タグ付きのイメージインデックス 1 つと、その子の manifest（イメージ本体と BuildKit の attestation）が push されます。Keep の保持数は manifest 単位で数えるので、残るビルドの数は保持数のおよそ 3 分の 1 です
- Keep は Delete より優先されます。Keep から外れても、Delete の経過時間に達するまでは残ります
- デプロイしているイメージが守られるのは、それが直近のビルドである間だけです。デプロイの失敗が続いたときや、手動で古いリビジョンに戻したときは、Keep から外れ、経過時間に達すると削除されます
- `--no-dry-run` を省くと、それまでの dry-run の設定が引き継がれます

### 2. Cloud Run

`main` への push で `.github/workflows/deploy.yml` が実行され、イメージを Artifact Registry に push して、同じイメージからサービス 1 つとジョブ 2 つをデプロイします。手動実行は Actions の「Deploy to Cloud Run」から行います。

| 種類     | 名前                | 入口                                    | 役割                                      |
| -------- | ------------------- | --------------------------------------- | ----------------------------------------- |
| サービス | `urawa-support-hub` | `src/entrypoints/service/main.ts`       | 通知送信（Cloud Tasks から呼ばれる HTTP） |
| ジョブ   | `collect-tickets`   | `src/entrypoints/job/collectTickets.ts` | チケットの収集と通知タスクの登録          |
| ジョブ   | `send-summary`      | `src/entrypoints/job/sendSummary.ts`    | 月次サマリーの送信                        |

設定値（メモリ、タイムアウト、インスタンス数、同時実行数、再試行回数、`deno run` の権限、サービスアカウント、Secret）は `.github/workflows/deploy.yml` を参照してください。

- サービスは `--no-allow-unauthenticated` でデプロイされるため、呼び出すには `roles/run.invoker` が必要です
- ジョブは Dockerfile の CMD を `--args` で上書きして `src/entrypoints/job/` の入口を起動し、処理が成功すると終了コード 0、失敗すると 1 で終わります
- `deno run` の権限は入口ごとに分けています。Playwright を起動する `collect-tickets` だけが `--allow-run`・`--allow-write` を持ちます

再試行の回数の理由:

- `collect-tickets`: 収集は再実行しても結果が変わらない（チケットは upsert、通知タスクは同名のタスクを成功扱いにする）。スクレイピング対象のサイトのどれかの取得に失敗したとき、または通知タスクの登録が 1 件でも失敗したときは終了コード 1 になるので、再試行で収集と登録をやり直す。ジョブの再試行は間隔を空けずに始まるため、回数は少なくしている
- `send-summary`: 再実行すると LINE に同じサマリーが重複して送られうるため、再試行しない。失敗したときは原因を直してから手動で実行する（下記）

#### 環境変数（初回のみ）

`deploy.yml` はシークレット以外の環境変数を設定しません。初回デプロイ後に、サービスとジョブへ直接設定します（以降のデプロイでも保持されます）。

```bash
gcloud run services update urawa-support-hub \
  --region=GC_REGION \
  --update-env-vars="SUPABASE_URL=https://xxxxx.supabase.co"

gcloud run jobs update collect-tickets \
  --region=GC_REGION \
  --update-env-vars="SUPABASE_URL=https://xxxxx.supabase.co,GC_PROJECT_ID=YOUR_PROJECT_ID,CLOUD_TASKS_SERVICE_ACCOUNT=SA_EMAIL,CLOUD_RUN_NOTIFICATION_URL=https://<Cloud Run URL>/api/send-notification"

gcloud run jobs update send-summary \
  --region=GC_REGION \
  --update-env-vars="SUPABASE_URL=https://xxxxx.supabase.co"
```

| 変数                          | サービス | `collect-tickets` | `send-summary` |
| ----------------------------- | -------- | ----------------- | -------------- |
| `SUPABASE_URL`                | ✅       | ✅                | ✅             |
| `GC_PROJECT_ID`               |          | ✅                |                |
| `CLOUD_TASKS_SERVICE_ACCOUNT` |          | ✅                |                |
| `CLOUD_RUN_NOTIFICATION_URL`  |          | ✅                |                |
| `CLOUD_TASKS_LOCATION`        |          | 任意              |                |
| `GCP_REGION`                  |          | 任意              |                |

Cloud Tasks のロケーションは `CLOUD_TASKS_LOCATION`、なければ `GCP_REGION`、どちらもなければ `asia-northeast1` になります。

設定済みの環境変数の確認（値が表示されるので、共有する画面やログには貼らない）:

```bash
gcloud run jobs describe collect-tickets --region=GC_REGION \
  --format='yaml(spec.template.spec.template.spec.containers[0].env)'
```

`NODE_ENV=production` と `PORT=8080` は `Dockerfile` の `ENV` で設定されています。ジョブも同じイメージを使い、`--args` で上書きするのは CMD だけなので、サービスと両ジョブのどちらにも設定は不要です。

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

ジョブの設定は `infrastructure/scheduler/config.yaml` にあり、`main` への push で `infrastructure/scheduler/**` か `.github/workflows/deploy-scheduler.yml` に変更があると、`deploy-scheduler.yml` が Scheduler のジョブを作成・更新します。Scheduler は Cloud Run Admin API（`https://run.googleapis.com/v2/projects/PROJECT_ID/locations/GC_REGION/jobs/JOB:run`）を `GC_SA_SCHEDULER` の OAuth トークンで呼び、Cloud Run ジョブを実行します。

| Scheduler のジョブ        | 実行する Cloud Run ジョブ | 起動するタイミング |
| ------------------------- | ------------------------- | ------------------ |
| `daily-ticket-collection` | `collect-tickets`         | 毎日               |
| `monthly-ticket-summary`  | `send-summary`            | 毎月 1 回          |

スケジュール・タイムゾーン・再試行の設定は `infrastructure/scheduler/config.yaml` を参照してください。

- `jobs:run` は実行を開始した時点で成功を返すため、Scheduler の再試行の対象は「実行を開始できなかった」場合だけ。処理の失敗はジョブの再試行（`--max-retries`）で扱う
- 月次サマリーは、API の応答が失われて Scheduler が再試行すると二重に送信されうるため、再試行しない
- 処理が失敗しても Scheduler 上は成功のままになる。成否はジョブの実行（`gcloud run jobs executions list`）で確認する

`deploy-scheduler.yml` は、Scheduler のジョブを更新する前に次を確かめ、満たさなければ Scheduler を変更せずに失敗します（環境変数は名前だけを確かめ、値はログに出しません）。

- Cloud Run ジョブ（`cloudRunJob`）が存在する
- ジョブに `requiredEnv` の環境変数が設定されている
- `GC_SA_SCHEDULER` に、ジョブ単位の `roles/run.invoker` が付与されている（プロジェクト単位の付与は見ないので、ジョブに付与する）

更新中は Scheduler のジョブを一時停止し、OAuth だけが設定されたことを確かめてから再開します。途中で失敗した場合は一時停止のまま残るので、原因を直してワークフローを再実行します。

#### 事前準備

- `deploy.yml` でジョブをデプロイし、環境変数を設定しておく（[2. Cloud Run](#2-cloud-run)）
- `GC_SA_SCHEDULER` に、各ジョブの `roles/run.invoker`（`run.jobs.run` を含む）を付与する（[GCP サービスアカウント権限](security/gcp-service-account-permissions.md)）
- GitHub Secrets に `GC_SA_SCHEDULER` を登録する

#### 通知タイミングの設定を変えたとき

`NOTIFICATION_TIMING_CONFIG`（`src/domain/config/NotificationConfig.ts`）を変えると、登録済みのタスクは送信時刻が合わずに送られません。デプロイの後に収集を手動で実行し、新しい時刻のタスクを登録します（翌朝の収集を待つと、その間の通知が失われることがあります）。

```bash
gcloud run jobs execute collect-tickets --region=GC_REGION --wait
```

#### 確認

```bash
gcloud scheduler jobs describe daily-ticket-collection --location=GC_REGION
gcloud scheduler jobs run daily-ticket-collection --location=GC_REGION
gcloud logging read 'resource.type=cloud_scheduler_job' --limit=5
gcloud run jobs executions list --job=collect-tickets --region=GC_REGION --limit=5
gcloud logging read 'resource.type=cloud_run_job' --limit=20
```

### 5. Terraform

次の GCP リソースは `infrastructure/terraform/` で定義し、手元で `plan`・`apply` します。CI からは実行しません。

- Cloud Run のサービスとジョブ（イメージを除く）
- Cloud Scheduler のジョブ、Cloud Tasks のキュー、Artifact Registry
- Secret Manager の入れ物（値は含まない）
- サービスアカウントと IAM の付与、Workload Identity Federation

Supabase・GitHub の設定、API の有効化、state のバケットは含みません。

- Cloud Run のイメージの差し替えは `deploy.yml` が行う
- `deploy.yml`・`infrastructure/scheduler/config.yaml`・`infrastructure/artifact-registry/cleanup-policy.json` にも同じ設定がある。値を変えるときは両方を同じ値にする（片方だけを変えると、次のデプロイか `apply` で元に戻る）
- Cloud Run の環境変数とキューの設定を `gcloud` で変えたときも、Terraform（`terraform.tfvars` を含む）を同じ値にする
- IAM は、Terraform に書いた付与だけを管理する。手作業で足した付与は `plan` に出ない
- Terraform と google プロバイダの版は `infrastructure/terraform/versions.tf` で固定している

#### state のバケット（初回のみ）

state にはリソースの属性が平文で入るため、非公開のバケットに置きます。バケット名はコミットしません。

```bash
gcloud storage buckets create gs://STATE_BUCKET --project=YOUR_PROJECT_ID \
  --location=GC_REGION --uniform-bucket-level-access --public-access-prevention
gcloud storage buckets update gs://STATE_BUCKET --versioning
```

#### 実値のファイル

プロジェクト ID、サービスアカウントの名前、IAM の付与の一覧などの実値は、`infrastructure/terraform/terraform.tfvars`（または `terraform.tfvars.json`）に書きます。項目は `terraform.tfvars.example` を参照してください。どちらも `.gitignore` で除外しています。シークレットの値は書きません。控えは、パスワードマネージャーなどの非公開の場所に置きます。

#### 実行

```bash
gcloud auth application-default login
cd infrastructure/terraform
terraform init -backend-config="bucket=STATE_BUCKET"
terraform plan -out=tfplan
```

差分が意図したものだけであることを確かめてから適用します（保存した `plan` の `apply` は確認を求めません）。

```bash
terraform apply tfplan
```

- `plan` から `apply` までの間に `deploy.yml` が動くと、Cloud Run のイメージが `plan` の時点の版に戻る。`deploy.yml` が動いていないことを確かめ、`plan` の直後に `apply` する
- Cloud Run を変えた後は、サービスとジョブのイメージが最新のコミットのものであることを確かめる
- `plan` の出力には実値が入る。Issue や PR に貼らない

## トラブルシューティング

**Supabase に接続できない**

```bash
supabase status
deno task db:restart
```

Docker Compose から接続する場合は、`SUPABASE_URL` が `host.docker.internal:54321` になっていることを確認します（`docker-compose.yml` で設定済み）。

**通知タスクが作成されない**

- ジョブのログに `Job <ジョブ名> refused` の ERROR が出て終了コード 1 で終わっていれば、`CLOUD_RUN_JOB` がない環境で、`SUPABASE_URL` がローカルでないと判定され、何もせずに終了している（理由はログの `reason`）。Cloud Run のジョブでは実行環境が `CLOUD_RUN_JOB` を設定するので、本番で出た場合は判定（`src/config/app-config.ts`・`src/config/local-run-guard.ts`）を確かめる
- 収集ジョブのログに `Notification scheduler is not configured; notifications are not scheduled` の warning が出ていれば、`CLOUD_RUN_JOB` がない環境と判定され、通知を登録していない。Cloud Run のジョブでは実行環境が `CLOUD_RUN_JOB` を設定するので、本番で出た場合は判定（`src/config/app-config.ts`）を確かめる
- 収集処理は 48 時間以内に送る通知だけを登録する。それより先の通知は、範囲に入った日の収集で登録される
- `CLOUD_RUN_NOTIFICATION_URL` が未設定だと、通知の登録が失敗して収集ジョブが終了コード 1 で失敗する（48 時間以内に送る通知がない日は登録しないので、成功のまま気づかない）
- 本番では `notifications` キューが `CLOUD_TASKS_LOCATION`（または `GCP_REGION`、既定 `asia-northeast1`）に存在するか確認する
- Cloud Run のサービスアカウント（`collect-tickets` も同じ）が `CLOUD_TASKS_SERVICE_ACCOUNT` として振る舞える（`iam.serviceAccounts.actAs`）か確認する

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
