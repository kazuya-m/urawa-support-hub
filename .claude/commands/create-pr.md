---
description: 'CLAUDE.md の規則（日本語のタイトル、Issue の自動クローズ、Stacked PR）に従って GitHub の Pull Request を作る'
---

# Pull Request を作る

応答はすべて日本語で行う。

## 1. 事前確認

```bash
git status                 # 未コミットの変更がないこと
git branch --show-current  # feature/#<番号>_<説明> または fix/#<番号>_<説明>
git log --oneline main..HEAD
git diff main...HEAD
```

- `/pre-commit` の必須コマンドがすべて通っていること
- 差分に秘密情報や本番の値（GCP プロジェクト ID など）が含まれていないこと
- 差分が Issue の範囲に収まっていること

ブランチがリモートにない場合は push する。

```bash
git push -u origin "$(git branch --show-current)"
```

## 2. PR を作る

- タイトル: 日本語で、末尾に `#<番号>` を付ける。例: `.dockerignore の存在しないパスを削除し、supabase/ を除外する #238`
- 本文: 日本語で、`Closes #<番号>` を含める

```bash
gh pr create --base main --title "<変更内容> #<番号>" --body "$(cat <<'EOF'
Closes #<番号>

## 概要

- 何を、なぜ変えたか

## 判断した点

- 選ばなかった案と、その理由

## 保留事項

- この PR で扱わなかったことと、その扱い先

## テスト

- [x] `deno task pre-commit`
- [x] `deno test src/ --allow-env --allow-net=127.0.0.1`
- [ ] CI の統合テスト（DB を読み書きする変更の場合）
EOF
)"
```

- 変更で古くなった設計ドキュメントがあれば、本文の「#215 で追従するドキュメント」に列挙する
- Issue の完了条件を一部しか満たさない場合は、`Closes` ではなく `Refs #<番号>` にし、残りを保留事項に書く

## 3. Stacked PR（依存関係のある作業）

1 つの Issue を複数 PR に分ける場合や、依存関係のある Issue を続けて対応する場合は、`gh stack` を使う（CLAUDE.md）。

```bash
gh stack submit   # 各層のブランチを push し、PR を作ってスタックにつなげる
gh stack view     # 層・PR・状態を確かめる
gh stack link     # 既にある PR を下から順にスタックにつなげる
```

- 各 PR は、単独で CI が通る状態を保つ
- base の付け替えや rebase を手で行わず、`gh stack` に任せる
- `gh stack` を実行できない環境（クラウドセッションなど）では、下の層のブランチを base にした PR を作るところまで行う。`gh stack link` はオーナーに依頼する

## 4. 作成後

- PR の URL を示す
- CI の結果を確かめ、失敗していれば直す
