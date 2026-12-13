# urawa-support-hub

浦和レッズのアウェイ戦チケットの販売情報を毎日収集し、販売開始の前に LINE で通知するシステムです。

## 機能

- J リーグチケットとサンフレッチェ広島公式サイトから、アウェイ戦のチケット情報を毎朝収集する
- 販売開始の前日 20:00・1 時間前・15 分前に、LINE で通知する
- 毎月 1 日に、販売中・販売前のチケットの一覧を LINE で送る

## 構成

```mermaid
flowchart TB
  sites[チケット販売サイト]

  subgraph gcp[Google Cloud]
    scheduler[Cloud Scheduler]
    collect[Cloud Run ジョブ<br/>collect-tickets<br/>毎朝の収集]
    summary[Cloud Run ジョブ<br/>send-summary<br/>毎月 1 日の一覧]
    tasks[Cloud Tasks]
    service[Cloud Run サービス<br/>通知の送信]
  end

  db[(Supabase<br/>PostgreSQL)]
  line[LINE]

  scheduler --> collect
  scheduler --> summary
  collect -- Playwright --> sites
  collect -- 通知の登録 --> tasks
  tasks -- 送信時刻 --> service
  collect --> db
  service --> db
  summary --> db
  service --> line
  summary --> line
```

- 言語・ランタイム: TypeScript、Deno
- 実行基盤: Google Cloud Run、Cloud Scheduler、Cloud Tasks
- データベース: Supabase PostgreSQL
- 通知: LINE Messaging API
- CI/CD: GitHub Actions

## 開発

必要なもの: Deno、Docker、Supabase CLI

```bash
deno task db:start     # ローカルの Supabase を起動
cp .env.example .env   # ローカル専用の環境変数
deno task dev          # Docker でサービスを起動
deno task pre-commit   # 型チェック・Lint・フォーマットの確認
deno task test:unit    # 単体テスト
```

## ドキュメント

- [セットアップガイド](docs/setup-guide.md): 環境構築・デプロイ・環境変数
- [要件定義](docs/requirements.md)
- [ドキュメント索引](docs/INDEX.md)
- 開発のルール: [CLAUDE.md](CLAUDE.md)
