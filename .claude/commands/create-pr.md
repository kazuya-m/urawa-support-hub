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

- CLAUDE.md の「必須コマンド」節のコマンドがすべて通っていること
- 差分に秘密情報や本番の値（GCP プロジェクト ID など）が含まれていないこと
- 差分が Issue の範囲に収まっていること

ブランチがリモートにない場合は push する。

```bash
git push -u origin "$(git branch --show-current)"
```

## 2. PR を作る

タイトルと本文は、CLAUDE.md の「ブランチ・コミット・PR」節に従う（日本語、タイトル末尾の `#<番号>`、本文の `Closes #<番号>`）。リポジトリに PR テンプレートがあれば、その見出しに従う。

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

- [x] CLAUDE.md の必須コマンド
- [ ] CI の統合テスト（DB を読み書きする変更の場合）
EOF
)"
```

- 変更で古くなった設計ドキュメントがあれば、本文の「#215 で追従するドキュメント」に列挙する
- Issue の完了条件を一部しか満たさない場合は、`Closes` ではなく `Refs #<番号>` にし、残りを保留事項に書く

## 3. Stacked PR（依存関係のある作業）

1 つの Issue を複数 PR に分ける場合や、依存関係のある Issue を続けて対応する場合は、`gh pr create` ではなく、CLAUDE.md の「Stacked PR」節の手順（`gh stack submit` など）で PR を作る。`gh stack` を実行できない環境での扱いも、同じ節に従う。

## 4. 作成後

- PR の URL を示す
- CI の結果を確かめ、失敗していれば直す
