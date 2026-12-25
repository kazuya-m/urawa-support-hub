# スクレイピング対象サイト構造

セレクタの正本は `src/infra/scrapers/`（`scrapeJLeague.ts`・`scrapeHiroshima.ts`）、取り出した文字列の解釈の正本は `src/domain/parsers/`（`jleagueDetailPage.ts`・`hiroshimaSchedule.ts`）です。サイトの構造が変わったときは、コードとこのドキュメント、`tests/fixtures/` を合わせて更新します。

## Jリーグチケット

### 1. AWAYタブの構造

`https://www.jleague-ticket.jp/club/ur/`ページに存在するAWAYタブの要素です。
アウェイの試合は初めから HTML に含まれ、非表示になっているだけなので、クリックせずに読み取ります。

```html
<ul class="ticket-tab js-ticket-tab">
  <li class="show-tab"><span>HOME</span></li>
  <li><span>AWAY</span></li>
</ul>
```

### 2. 各試合のチケット購入リンクリスト

アウェイタブに表示される試合のリストの構造。
「チケット購入」ボタンの設定されているリンクに遷移すると、個別の試合のチケット一覧ページが表示される。

```html
<!-- AWAYタブ構造（簡素化版） -->
<ul class="ticket-tab-child js-ticket-tab-child">
  <li class="show-tab-child">
    <div class="game-list">
      <ul>
        <li>
          <div class="comp">
            <div class="comp-ttk">
              <span class="bg-j1"></span>明治安田Ｊ１リーグ
            </div>
          </div>
          <div class="vs-box">
            <div class="vs-box-info">
              <span class="vs-box-info-day c-saturday">9/13</span>
              <span class="vs-box-info-time">19:00</span>
            </div>
            <div class="vs-box-place">
              <p class="team-name">ガンバ大阪</p>
              <span>パナソニック　スタジアム　吹田</span>
            </div>
            <div class="vs-box-ticket">
              <span class="ticket-status vacant" href="/sales/perform/2527755/001">
                チケット購入
              </span>
            </div>
            <div class="vs-box-status">
              <div class="comp-status bg-vacant">空席あり</div>
            </div>
          </div>
        </li>
        <!-- 他の試合も同様の構造 -->
      </ul>
    </div>
  </li>
</ul>
```

### 3. 個別試合のチケット一覧ページ

試合情報と、席種ごとの発売スケジュールを取得します。席種ごとのブロックは折りたたまれていて、初めは非表示です。

| 取得する情報       | セレクタ                                      |
| ------------------ | --------------------------------------------- |
| 試合名・大会名     | `.game-info-ttl`                              |
| 試合日時           | `.game-info-day` 内の `.day`・`.time`         |
| 席種ごとのブロック | `.list-wrap`                                  |
| 席種名             | `.list-wrap` 内の `.list-items-cts-desc h5`   |
| 発売スケジュール   | `.list-wrap` 内の `.info-schedule-list .item` |
| 販売区分           | `.item` 内の `.title`                         |
| 発売日時           | `.item` 内の `.date`                          |

**抽出ルール**:

- 席種名にアウェイのキーワードを含む `.list-wrap` だけを対象にする
- キーワードは、全角・半角と大文字・小文字を区別せずに比べる
- VIP 席・駐車券・車いす席などだけのページは、期待どおりの除外として INFO を出す。アウェイ席が見つからない理由がほかにないページは WARNING を出す
- 販売区分（`.title`）が一般販売の `.date` を発売日時とする（先行販売は除外）。一般販売の表記はクラブによって違うので、`src/domain/parsers/generalSaleTitle.ts` で判定する
- 発売日時の形式（`JLeagueDataParser.ts` が解釈する）
  - 発売前: `08/15(金)10:00〜`
  - 発売後: `〜09/12(金)23:59`
  - 期間: `08/15(金)10:00〜09/12(金)23:59`

## サンフレッチェ広島公式サイト

`https://www.sanfrecce.co.jp/tickets/schedule` の試合スケジュール表（`tr.cmn--btr` の行）から、浦和レッズ戦の行を取得します。販売日の列は、複数の試合が rowspan で共有することがあります。
