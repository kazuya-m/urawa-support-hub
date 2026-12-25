import { assertEquals } from 'std/assert/mod.ts';
import {
  interpretJLeagueDetailPage,
  type JLeagueDetailPage,
  type JLeagueSaleSchedule,
  type JLeagueSeatSection,
} from '../jleagueDetailPage.ts';

const LEAGUE_TITLE = '名古屋グランパス対浦和レッズ　明治安田Ｊ１リーグ';

const seat = (seatType: string, schedules: JLeagueSaleSchedule[] = []): JLeagueSeatSection => ({
  seatType,
  schedules,
});

const interpret = (page: Partial<JLeagueDetailPage>, listedMatchName = '一覧の試合名') =>
  interpretJLeagueDetailPage(
    { title: LEAGUE_TITLE, matchDay: null, kickoffTime: null, seatSections: [], ...page },
    listedMatchName,
  );

Deno.test('interpretJLeagueDetailPage - 試合名と大会名', async (t) => {
  await t.step('全角スペースで分け、全角の表記を保つ', () => {
    const detail = interpret({ title: '\n 横浜Ｆ・マリノス対浦和レッズ　ＹＢＣルヴァンカップ ' });
    assertEquals(detail.matchName, '横浜Ｆ・マリノス対浦和レッズ');
    assertEquals(detail.competition, 'ＹＢＣルヴァンカップ');
  });

  await t.step('全角スペースがなければ大会名なし', () => {
    const detail = interpret({ title: '東京ヴェルディ対浦和レッズ【車いす】' });
    assertEquals(detail.matchName, '東京ヴェルディ対浦和レッズ【車いす】');
    assertEquals(detail.competition, undefined);
  });

  for (const title of [null, ' \n ']) {
    await t.step(`タイトルが ${JSON.stringify(title)} なら一覧の試合名を使う`, () => {
      assertEquals(interpret({ title }).matchName, '一覧の試合名');
    });
  }
});

Deno.test('interpretJLeagueDetailPage - 試合日時', async (t) => {
  await t.step('日付と時刻を空白でつなぐ', () => {
    const detail = interpret({ matchDay: ' 2027/02/27 ', kickoffTime: '\n15:05' });
    assertEquals(detail.matchDateTime, '2027/02/27 15:05');
  });

  await t.step('片方がなければ試合日時なし', () => {
    assertEquals(interpret({ matchDay: '2027/02/27' }).matchDateTime, undefined);
    assertEquals(interpret({ kickoffTime: '15:05' }).matchDateTime, undefined);
  });
});

Deno.test('interpretJLeagueDetailPage - アウェイ席の席種', async (t) => {
  await t.step('アウェイの席種を、除外キーワードを含む席も含めて元の表記で返す', () => {
    const detail = interpret({
      seatSections: [
        seat('ホーム自由席'),
        seat(' ミックス指定 '),
        seat('プレミアムシートビジター'),
        seat('ＡＷＡＹ指定席'),
        seat(''),
      ],
    });
    assertEquals(detail.awaySeatTypes, [
      'ミックス指定',
      'プレミアムシートビジター',
      'ＡＷＡＹ指定席',
    ]);
  });
});

Deno.test('interpretJLeagueDetailPage - 一般発売日時', async (t) => {
  const saleDateOf = (...seatSections: JLeagueSeatSection[]) =>
    interpret({ seatSections }).generalSaleDate;

  await t.step('先行販売を除き、一般発売の日時を選ぶ', () => {
    assertEquals(
      saleDateOf(seat('ビジター指定席', [
        { title: '【会員】先行／ＱＲチケット', date: '08/12(金)12:00〜' },
        { title: '■《変動》一般発売／ＱＲチケット', date: ' 08/15(金)10:00〜 ' },
        { title: '一般発売／店頭発券', date: '08/16(土)10:00〜' },
      ])),
      '08/15(金)10:00〜',
    );
  });

  await t.step('「一般価格販売」も一般発売とみなし、ほかの販売を除く', () => {
    assertEquals(
      saleDateOf(seat('アウェイ指定席', [
        { title: '【セブン-イレブン発券】セブン-イレブン先行', date: '12/26(土)08:00〜' },
        { title: '【ＱＲ発券】一般価格販売', date: '12/26(土)10:00〜' },
      ])),
      '12/26(土)10:00〜',
    );
  });

  await t.step('ホーム席の発売日時は使わない', () => {
    assertEquals(
      saleDateOf(
        seat('ホーム自由席', [{ title: '一般発売', date: '08/01(金)10:00〜' }]),
        seat('ビジター指定席', [{ title: '一般発売', date: '08/15(金)10:00〜' }]),
      ),
      '08/15(金)10:00〜',
    );
  });

  await t.step('一般発売の日時がない席は飛ばし、次のアウェイ席から選ぶ', () => {
    assertEquals(
      saleDateOf(
        seat('ミックス指定席', [{ title: '一般発売', date: ' ' }]),
        seat('ビジター指定席', [{ title: '一般発売', date: '08/15(金)10:00〜' }]),
      ),
      '08/15(金)10:00〜',
    );
  });

  await t.step('一般発売がなければ日時なし', () => {
    assertEquals(
      saleDateOf(seat('ビジター指定席', [{ title: '先行販売', date: '08/15(金)10:00〜' }])),
      undefined,
    );
  });
});

Deno.test('interpretJLeagueDetailPage - ページの判定', async (t) => {
  const cases: {
    name: string;
    title?: string;
    seats: string[];
    listedMatchName?: string;
    expected: 'away' | 'excluded' | 'no_away_seats';
  }[] = [
    { name: 'アウェイ席がある', seats: ['ホーム自由席', 'アウェイ指定席'], expected: 'away' },
    {
      name: '除外されないアウェイ席が 1 つでもある',
      seats: ['プレミアムシートビジター', 'ゴール裏ビジター指定'],
      expected: 'away',
    },
    {
      name: '大会名の位置に除外キーワードがあっても、アウェイ席があれば収集する',
      title: '名古屋グランパス対浦和レッズ　ＶＩＰシート',
      seats: ['アウェイ指定席'],
      expected: 'away',
    },
    {
      name: '試合名に除外キーワードがある',
      title: '東京ヴェルディ対浦和レッズ【車いす】',
      seats: ['ゴール裏ビジター自由'],
      expected: 'excluded',
    },
    {
      name: '試合名に全角の除外キーワードがある',
      title: '【ＶＩＰ】東京ヴェルディ対浦和レッズ',
      seats: ['ビジター自由'],
      expected: 'excluded',
    },
    {
      name: '一覧の試合名に除外キーワードがある（タイトルなし）',
      title: '',
      listedMatchName: '【駐車券】ガンバ大阪対浦和レッズ',
      seats: [],
      expected: 'excluded',
    },
    {
      name: '全角の「ＶＩＰ」とアウェイを両方含む席だけ',
      seats: ['ホーム自由席', 'ＶＩＰアウェイ席'],
      expected: 'excluded',
    },
    {
      name: 'VIP 席だけのページ',
      title: '名古屋グランパス対浦和レッズ　ＶＩＰシート',
      seats: ['グランドVIPペア(駐車券１台分付)', 'ロイヤルVIPグレード１駐車券付'],
      expected: 'excluded',
    },
    {
      name: '駐車券だけのページ',
      title: '名古屋グランパス対浦和レッズ　駐車券販売',
      seats: ['東駐車場', '南駐車場'],
      expected: 'excluded',
    },
    {
      name: 'タイトルに出ない、除外席だけのページ',
      seats: ['ＶＩＰ席', '東駐車場'],
      expected: 'excluded',
    },
    { name: 'ホーム席だけのページ', seats: ['ホーム自由席', 'VIP席'], expected: 'no_away_seats' },
    { name: '席種が 1 つも取れないページ', seats: [], expected: 'no_away_seats' },
  ];

  for (const { name, title, seats, listedMatchName, expected } of cases) {
    await t.step(`${name} → ${expected}`, () => {
      const detail = interpret(
        { title: title ?? LEAGUE_TITLE, seatSections: seats.map((name) => seat(name)) },
        listedMatchName,
      );
      assertEquals(detail.verdict, expected);
    });
  }
});
