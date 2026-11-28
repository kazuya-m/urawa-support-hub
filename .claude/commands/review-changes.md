---
description: 'このブランチの全変更（コミット済み + 作業中）を、CLAUDE.md のルールと Issue の完了条件に照らしてレビューする'
---

# ブランチの変更をレビューする

応答とレポートはすべて日本語で行う。肯定を目的とせず、批判的かつ建設的に指摘する。

## 1. 変更の把握

```bash
git branch --show-current
git status
git log --oneline main..HEAD
git diff main --stat               # コミット済み + 作業中
git ls-files --others --exclude-standard
```

ブランチ名から Issue 番号を取り出し、Issue の本文と完了条件を読む。親 Issue があれば、その本文も読む。

## 2. 機械的な確認（CLAUDE.md の必須コマンド）

```bash
deno task pre-commit                              # deno check src/ + deno lint + deno fmt --check
deno test src/ --allow-env --allow-net=127.0.0.1
```

export しているものを削除・改名・型変更している場合は、`deno check tests/ scripts/` も実行する。`main` の結果からエラーが増えていないことを確かめる。

## 3. 観点

### セキュリティ（最優先）

- 秘密情報や本番の値（GCP プロジェクト ID など）がコード・設定・ドキュメントに入っていない
- 権限が最小になっている（`docs/security/` を参照）
- エラーメッセージやログに秘密情報が出ない

### アーキテクチャ（CLAUDE.md の 3 ルール）

構成は、#204 の最終形（`src/entrypoints/`・`src/usecases/`・`src/domain/`・`src/infra/`・`src/config/`・`src/shared/`）へ移行中。

1. `domain/` が、`infra/`・`usecases/`・`entrypoints/`・外部ライブラリ（Supabase、Playwright など）を import していない。ログ出力と現在時刻の取得をしていない（時刻は引数で受け取る）
2. `infra/` は外部とのやり取りだけを行い、業務判断を持たない
3. `usecases/` が両者をつなぎ、手順を上から順に書いている。`infra/` は型だけを参照し、具象の生成は `entrypoints/` の入口で行う

- 状態を持つ `infra/` の部品は class、状態を持たない処理（`domain/` の判断、usecase、controller、runJob）は関数で書いている
- インターフェースのファイルを作っていない。依存の型は、使う側が `Pick<具象, 'メソッド'>` で宣言している
- 新しいコードが、既存コードのルール違反に合わせていない
- ディレクトリの移動が、その Issue の担当範囲に限られている。担当外の作業で、新しいディレクトリ（`src/infra/` など）を作っていない

### テスト

- 対象と同じ階層の `__tests__/<対象ファイル名>.test.ts` にある
- Mock クラスを作らず、インラインスタブを使っている。スタブはキャスト（`as unknown as T` など）せずに型を満たしている
- 入口（`src/entrypoints/service/main.ts`、`src/entrypoints/job/` の runJob 以外）を import していない
- skip していない。`--allow-all` を使っていない
- DB を読み書きする変更に、`tests/integration/` の統合テストがある

### コメント

- 実装を説明するコメントがない（コードの言い換え、作業の経緯や理由、回避策、関数の契約や JSDoc）
- 例外は、コードから読み取れない外部の制約（API の仕様、実行環境の競合など）だけで、1 行で書いている

### 正しさ・性能

- 外部 API の異常な応答（空の応答、部分的な失敗、再試行による重複）を、黙って正常として扱っていない
- N+1 のクエリや、不要な逐次の外部呼び出しがない
- Cloud Run のリソース（メモリ、タイムアウト）と、Cloud Tasks の制約（スケジュールの上限など）の範囲に収まっている

### ドキュメント

- コードと食い違う記述を増やしていない。食い違った場合は、コードと設定ファイルを正とする
- 実装と乖離している設計ドキュメント（CLAUDE.md の索引を参照）を根拠にしていない。古くなった箇所は、PR の「#215 で追従するドキュメント」に列挙している

### Issue とブランチ・PR

- Issue の完了条件を満たしている。満たしていない項目は、PR の保留事項にある
- 差分が Issue の範囲に収まっている
- ブランチ名・コミット・PR が CLAUDE.md の規則に従っている（Stacked PR の場合は `gh stack` の手順）

## 4. レポート

```markdown
# レビュー結果

- ブランチ / Issue: `<ブランチ名>` / #<番号> <タイトル>
- 総合判断: 承認 / 要修正 / 却下

## 完了条件

- [x] 満たしている項目
- [ ] 満たしていない項目（理由）

## 指摘

| 重要度 | ファイル:行  | 指摘 | 提案 |
| ------ | ------------ | ---- | ---- |
| 高     | `src/...:42` | ...  | ...  |

## 確認したコマンドと結果

- `deno task pre-commit`: 成功 / 失敗（内容）
- `deno test src/ ...`: N passed / 失敗（内容）
```

重要度の基準:

- 高: セキュリティの問題、3 ルール違反、型エラー、テストの失敗、完了条件の未達
- 中: テストの不足、CLAUDE.md の規則違反（コメント、スタブのキャストなど）、異常な応答の握りつぶし
- 低: 命名や読みやすさの改善
