import { assertEquals, assertRejects } from 'std/assert/mod.ts';
import { scrapeHiroshima } from '@/infra/scrapers/scrapeHiroshima.ts';
import { scrapeJLeague } from '@/infra/scrapers/scrapeJLeague.ts';

type Pages = Record<string, (request: Request) => Response | Promise<Response>>;

const TIMEOUTS = { navigation: 15000, element: 1000 };

const html = (body: string) =>
  new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });

const fixture = (name: string) => async () =>
  html(await Deno.readTextFile(new URL(`../fixtures/${name}`, import.meta.url)));

const navigationFailure = () => new Response(null, { status: 204 });

async function withSite<T>(pages: Pages, use: (origin: string) => Promise<T>): Promise<T> {
  const server = Deno.serve(
    { hostname: '127.0.0.1', port: 0, onListen: () => {} },
    (request) =>
      pages[new URL(request.url).pathname]?.(request) ?? new Response(null, { status: 404 }),
  );
  try {
    return await use(`http://127.0.0.1:${server.addr.port}`);
  } finally {
    await server.shutdown();
  }
}

async function captureWarnings<T>(
  run: () => Promise<T>,
): Promise<{ result: T; warnings: string[] }> {
  const original = console.log;
  const warnings: string[] = [];
  console.log = (line: string) => {
    const { severity, message } = JSON.parse(line);
    if (severity === 'WARNING') warnings.push(message);
  };
  try {
    return { result: await run(), warnings };
  } finally {
    console.log = original;
  }
}

const SHIMIZU = '/sales/perform/2528632/001';
const GAMBA = '/sales/perform/2527755/001';
const MARINOS = '/sales/perform/2529547/001';
const PARKING = '/sales/perform/2527757/001';

const clubPage = (awayRows: string) =>
  `<ul class="ticket-tab-child"><li></li>
    <li style="display: none"><div class="game-list"><ul>${awayRows}</ul></div></li></ul>`;

const scrapeClubPage = (origin: string) => scrapeJLeague(`${origin}/club/ur/`, TIMEOUTS);

// Playwright はシグナルの監視とタイマーをプロセスの終了まで残す
const PLAYWRIGHT_LEAKS = { sanitizeOps: false, sanitizeResources: false };

Deno.test('scrapeJLeague', PLAYWRIGHT_LEAKS, async (t) => {
  await t.step('非表示のアウェイのタブと詳細ページから文字列を取り出す', async () => {
    await withSite({
      '/club/ur/': fixture('sample-ticket-page.html'),
      [SHIMIZU]: fixture('sample-ticket-detail-page.html'),
      [GAMBA]: () => html('<h3 class="game-info-ttl">席種のないページ</h3>'),
      [MARINOS]: navigationFailure,
      [PARKING]: fixture('sample-ticket-detail-page.html'),
    }, async (origin) => {
      const { result, warnings } = await captureWarnings(() => scrapeClubPage(origin));

      assertEquals(result.listedCount, 4);
      assertEquals(result.matches.map(({ listed }) => listed.ticketUrl), [
        `${origin}${SHIMIZU}`,
        `${origin}${GAMBA}`,
        `${origin}${PARKING}`,
      ]);
      assertEquals(warnings, ['Failed to load J-League detail page']);

      const [shimizu, gamba, parking] = result.matches;
      assertEquals(shimizu.listed.matchDate, '9/23');
      assertEquals(shimizu.listed.venue, 'ＩＡＩスタジアム日本平');
      assertEquals(shimizu.listed.saleStatus, '発売開始');
      assertEquals(
        parking.listed.matchName,
        '【駐車券】ガンバ大阪対浦和レッズ パナソニック スタジアム 吹田',
      );

      const { detailPage } = shimizu;
      assertEquals(detailPage.title, '清水エスパルス対浦和レッズ　明治安田Ｊ１リーグ');
      assertEquals(detailPage.matchDay, '2025/09/23');
      assertEquals(detailPage.kickoffTime, '18:00');
      assertEquals(detailPage.seatSections.map(({ seatType }) => seatType), [
        'ビジター１Ｆ指定席',
        'アウェイ自由席',
        'ホーム自由席',
      ]);
      assertEquals(detailPage.seatSections[1].schedules, [
        { title: '一般発売／ＱＲチケット（Ｊチケ）', date: '08/20(金)10:00〜' },
      ]);

      assertEquals(gamba.detailPage, {
        title: '席種のないページ',
        matchDay: null,
        kickoffTime: null,
        seatSections: [],
      });
    });
  });

  await t.step('すべての詳細ページを開けなければ失敗する', async () => {
    await withSite({
      '/club/ur/': fixture('sample-ticket-page.html'),
      [SHIMIZU]: navigationFailure,
      [GAMBA]: navigationFailure,
      [MARINOS]: navigationFailure,
      [PARKING]: navigationFailure,
    }, async (origin) => {
      await captureWarnings(() =>
        assertRejects(
          () => scrapeClubPage(origin),
          Error,
          'All J-League detail pages failed to load (4 pages)',
        )
      );
    });
  });

  await t.step('必須の情報がない行は WARNING を出して除く', async () => {
    const row = '<li><div class="vs-box"><p class="team-name">清水エスパルス</p></div></li>';
    await withSite({ '/club/ur/': () => html(clubPage(row)) }, async (origin) => {
      const { result, warnings } = await captureWarnings(() => scrapeClubPage(origin));
      assertEquals(result, { listedCount: 0, matches: [] });
      assertEquals(warnings, ['J-League list extraction warnings']);
    });
  });

  await t.step('試合日のない行は WARNING を出して収集し、不正なリンクの行だけを除く', async () => {
    const row = (href: string) =>
      `<li><div class="vs-box-place"><p class="team-name">清水エスパルス</p><span>日本平</span></div>
        <div class="vs-box-ticket"><span class="ticket-status" href="${href}"></span></div></li>`;
    await withSite({
      '/club/ur/': () => html(clubPage(row('http://') + row(SHIMIZU))),
      [SHIMIZU]: fixture('sample-ticket-detail-page.html'),
    }, async (origin) => {
      const { result, warnings } = await captureWarnings(() => scrapeClubPage(origin));
      assertEquals(result.listedCount, 2);
      assertEquals(result.matches.map(({ listed }) => [listed.ticketUrl, listed.matchDate]), [
        [`${origin}${SHIMIZU}`, null],
      ]);
      assertEquals(warnings, [
        'J-League list extraction warnings',
        'Failed to load J-League detail page',
      ]);
    });
  });

  await t.step('試合のない一覧は、WARNING を出さずに 0 件になる', async () => {
    const page = clubPage('<li class="game-list-none">現在発売予定のチケットはありません</li>');
    await withSite({ '/club/ur/': () => html(page) }, async (origin) => {
      const { result, warnings } = await captureWarnings(() => scrapeClubPage(origin));
      assertEquals(result, { listedCount: 0, matches: [] });
      assertEquals(warnings, []);
    });
  });

  await t.step('日本語のページを要求する', async () => {
    let language: string | null = null;
    await withSite({
      '/club/ur/': (request) => {
        language = request.headers.get('accept-language');
        return html('');
      },
    }, async (origin) => {
      await scrapeClubPage(origin);
      assertEquals(language, 'ja-JP,ja;q=0.9,en;q=0.8');
    });
  });

  await t.step('一覧ページを開けなければ失敗する', async () => {
    await withSite({ '/club/ur/': navigationFailure }, async (origin) => {
      await assertRejects(() => scrapeClubPage(origin), Error, 'page.goto');
    });
  });
});

Deno.test('scrapeHiroshima', PLAYWRIGHT_LEAKS, async (t) => {
  await t.step('日程表の全行から、rowspan の後続行も含めて文字列を取り出す', async () => {
    await withSite(
      { '/schedule': fixture('sample-hiroshima-schedule-page.html') },
      async (origin) => {
        const rows = await scrapeHiroshima(`${origin}/schedule`, TIMEOUTS);

        assertEquals(
          rows.map(({ opponent, generalSaleCell, saleStatus }) => ({
            opponent,
            generalSaleCell,
            saleStatus,
          })),
          [
            {
              opponent: 'Ｖ・ファーレン長崎',
              generalSaleCell: { text: '4/2(金)12:00', rowspan: 2 },
              saleStatus: '販売開始前',
            },
            { opponent: '浦和レッズ', generalSaleCell: null, saleStatus: 'WEBで購入' },
            {
              opponent: '柏レイソル',
              generalSaleCell: { text: '4/23(金)12:00', rowspan: 1 },
              saleStatus: '販売開始前',
            },
          ],
        );
        assertEquals(
          rows[1].matchInfoHtml?.trim().replace(/\s+/g, ' '),
          '2026/27明治安田J1リーグ第35節<br>2027年<br><span class="font-weight-bold">5.16</span> [日]<br>13:00 K.O.',
        );
      },
    );
  });

  await t.step('行のない日程表は空になる', async () => {
    await withSite({ '/schedule': () => html('<p>準備中</p>') }, async (origin) => {
      assertEquals(await scrapeHiroshima(`${origin}/schedule`, TIMEOUTS), []);
    });
  });
});
