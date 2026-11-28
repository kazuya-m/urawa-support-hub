---
description: 'オープンな GitHub Issue を優先度つきで一覧し、選んだ Issue に対して CLAUDE.md の命名規則でブランチを作って作業を始める'
arguments:
  - name: issue_number
    description: '着手する GitHub Issue の番号'
    required: false
---

# Issue から作業を始める

応答はすべて日本語で行う。

## 使い方

- `/start-issue`: オープンな Issue を一覧し、着手する Issue を選んでもらう
- `/start-issue <番号>`: 指定した Issue でブランチを作る

## 手順

### 1. Issue を確認する

番号の指定がない場合は、オープンな Issue だけを取得する。

```bash
gh issue list --state open --limit 30 --json number,title,labels
```

優先度は次の順で判断する。

1. ラベル: `priority/now` → `priority/next` → `priority/later`
2. 親 Issue（例: #204）のサブ Issue 表にある「推奨着手順」と「依存」。依存先が完了していない Issue は推奨しない

出力の例:

```
priority/now:
  #214 挙動上の懸念の確認と修正（親: #204）
priority/next:
  #212 Playwright 抽象の全廃と scrapers / parsers の分離（依存: #249）
priority/later:
  #238 .dockerignore の存在しないパスを削除し、supabase/ の除外を決める

推奨: #214（priority/now、依存なし）
```

番号の指定がある場合は、その Issue の本文と、親 Issue があれば親の本文も読む。

### 2. 着手前に確認する

- CLAUDE.md と、Issue 本文の完了条件を読む
- 理解が 100% でない場合は、現時点の理解を明記して質問する
- 構成に関わる作業では、#204 の最終形（`src/entrypoints/`・`src/usecases/`・`src/domain/`・`src/infra/`）と「残すもの」「方針決定事項」を確認する

### 3. ブランチを作る

`main` を最新にしてから切る。`main` で直接実装しない。

```bash
git checkout main && git pull
git checkout -b "feature/#<番号>_<説明>"   # バグ修正は fix/#<番号>_<説明>
```

例: `feature/#238_dockerignore-cleanup`

### 依存関係のある作業（Stacked PR）

1 つの Issue を複数 PR に分ける場合や、依存関係のある Issue を続けて対応する場合は、`gh stack` で Stacked PR にする（CLAUDE.md）。

```bash
gh stack init   # スタックを始める
gh stack add    # 上に層を足す（ブランチ名も上の命名規則に従う）
```

- base の付け替えや rebase を手で行わず、`gh stack sync`・`gh stack rebase` に任せる
- `gh stack` を実行できない環境（クラウドセッションなど）では、下の層のブランチから切る。スタックへのつなぎ込み（`gh stack link`）はオーナーに依頼する
