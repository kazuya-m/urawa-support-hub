---
description: 'CLAUDE.md の必須コマンド（fmt・型チェック・lint・テスト）を実行し、変更を論理単位に分けてコミットする'
---

# コミット前の確認とコミット

応答はすべて日本語で行う。次の順に進め、途中で失敗したらそこで止めて問題を示す。

## 1. セキュリティの確認

変更したファイルに、次のものが含まれていないことを確かめる。1 つでもあれば、コミットに進まない。

- API キー・トークン・パスワードなどの秘密情報
- 本番の値（GCP プロジェクト ID、本番の URL など）
- `.env*` ファイルそのもの

## 2. 必須コマンド（CLAUDE.md）

```bash
deno fmt
deno task pre-commit                              # deno check src/ + deno lint + deno fmt --check
deno test src/ --allow-env --allow-net=127.0.0.1  # 単体テスト
```

- export しているものを削除・改名・型変更したときは、`deno check tests/ scripts/` も実行する。`main` で実行した結果から、エラーが増えていないことを確かめる
- DB を読み書きする変更では、`tests/integration/` に統合テストを書く。統合テストは Supabase が必要なので、CI で実行する
- skip で通さない。`--allow-all` は使わない

## 3. 変更の見直し

```bash
git status
git diff
```

CLAUDE.md の規則に反していないかを確かめる。

- 実装を説明するコメントがない（コードの言い換え、経緯、回避策、JSDoc）。外部の制約だけを 1 行で書いてよい
- テストは対象と同じ階層の `__tests__/<対象ファイル名>.test.ts` にある
- テストのスタブはキャストせずに型を満たし、依存の型は `Pick<具象, 'メソッド'>` で宣言している

## 4. 論理単位に分けてコミットする

コミットは、論理的な変更 1 つにつき 1 つにする。

- 良い例: `findByStatusIn で Supabase がデータを返さない応答を DatabaseError にする #214`
- 良い例: `Cloud Tasks エミュレーターのキュー名とプロジェクト ID をコードに揃える #234`
- 悪い例: `チケット管理をまとめて実装`

```bash
git add <関連するファイル>
git commit -m "<変更内容> #<Issue 番号>"
```

- メッセージは日本語で書き、末尾に Issue 番号を付ける
- `Co-Authored-By` などの付記と、ツールの生成表示を入れない
- `git add` のパスは改行せず、1 行に並べる
