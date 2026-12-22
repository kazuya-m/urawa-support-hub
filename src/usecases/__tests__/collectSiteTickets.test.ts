import { assertEquals } from 'std/assert/mod.ts';
import type { HiroshimaScheduleRow } from '@/domain/parsers/hiroshimaSchedule.ts';
import type { JLeagueScrapedMatch } from '@/infra/scrapers/scrapeJLeague.ts';
import { HiroshimaDataParser } from '@/infrastructure/services/scraping/sources/hiroshima/parser/HiroshimaDataParser.ts';
import { JLeagueDataParser } from '@/infrastructure/services/scraping/sources/jleague/parser/JLeagueDataParser.ts';
import type { Ticket } from '@/domain/entities/Ticket.ts';
import { collectHiroshimaTickets, collectJLeagueTickets } from '../collectSiteTickets.ts';

type LogEntry = { severity: string; message: string; jsonPayload: { metadata: unknown } };

async function captureLogs(run: () => Promise<Ticket[]>) {
  const original = console.log;
  const logs: LogEntry[] = [];
  console.log = (line: string) => logs.push(JSON.parse(line));
  try {
    const tickets = await run();
    return { tickets, logs };
  } finally {
    console.log = original;
  }
}

const messages = (logs: LogEntry[]) => logs.map((log) => `${log.severity}: ${log.message}`);

const NOW = new Date('2026-12-22T00:00:00Z');

function scrapedMatch(overrides: {
  title?: string;
  matchDay?: string | null;
  seats?: string[];
  saleStatus?: string | null;
} = {}): JLeagueScrapedMatch {
  return {
    listed: {
      matchName: '一覧の試合名',
      matchDate: '2/14',
      venue: 'ＭＵＦＧスタジアム',
      saleStatus: overrides.saleStatus ?? null,
      ticketUrl: 'https://example.com/sales/perform/1/001',
    },
    detailPage: {
      title: overrides.title ?? '東京ヴェルディ対浦和レッズ　明治安田Ｊ１リーグ',
      matchDay: overrides.matchDay === undefined ? '2027/02/14' : overrides.matchDay,
      kickoffTime: '14:00',
      seatSections: (overrides.seats ?? ['ゴール裏ビジター指定']).map((seatType) => ({
        seatType,
        schedules: [{ title: '一般発売', date: '12/23(水)12:00〜' }],
      })),
    },
  };
}

const collectJLeague = (...matches: JLeagueScrapedMatch[]) =>
  captureLogs(() =>
    collectJLeagueTickets({
      scrape: () => Promise.resolve({ listedCount: matches.length, matches }),
      parser: new JLeagueDataParser(),
      now: () => NOW,
    })
  );

Deno.test('collectJLeagueTickets', async (t) => {
  await t.step('一覧と詳細ページの情報からチケットを作る', async () => {
    const { tickets, logs } = await collectJLeague(scrapedMatch());

    assertEquals(tickets.length, 1);
    const [ticket] = tickets;
    assertEquals(ticket.matchName, '東京ヴェルディ対浦和レッズ');
    assertEquals(ticket.competition, 'J1リーグ');
    assertEquals(ticket.matchDate, new Date('2027-02-14T14:00:00+09:00'));
    assertEquals(ticket.saleStartDate, new Date('2026-12-23T12:00:00+09:00'));
    assertEquals(ticket.saleStatus, 'before_sale');
    assertEquals(ticket.venue, 'ＭＵＦＧスタジアム');
    assertEquals(ticket.ticketTypes, ['ゴール裏ビジター指定']);
    assertEquals(ticket.ticketUrl, 'https://example.com/sales/perform/1/001');
    assertEquals(ticket.scrapedAt, NOW);
    assertEquals(messages(logs), [
      'INFO: Starting ticket collection',
      'INFO: Ticket collection completed',
    ]);
    assertEquals(logs[1].jsonPayload.metadata, {
      source: 'jleague',
      totalCollected: 1,
      listed: 1,
    });
  });

  await t.step('一覧の完売表示を販売状況に使う', async () => {
    const { tickets } = await collectJLeague(scrapedMatch({ saleStatus: '空席なし' }));
    assertEquals(tickets[0].saleStatus, 'sold_out');
  });

  await t.step('VIP 席だけのページは INFO を出して除く', async () => {
    const { tickets, logs } = await collectJLeague(
      scrapedMatch({ title: '名古屋グランパス対浦和レッズ　ＶＩＰシート', seats: ['ロイヤルVIP'] }),
    );
    assertEquals(tickets, []);
    assertEquals(
      messages(logs)[1],
      'INFO: J-League detail page is excluded (VIP, parking or other special seats)',
    );
    assertEquals(logs[1].jsonPayload.metadata, {
      source: 'jleague',
      matchName: '名古屋グランパス対浦和レッズ',
      pageTitle: '名古屋グランパス対浦和レッズ　ＶＩＰシート',
      ticketUrl: 'https://example.com/sales/perform/1/001',
    });
  });

  await t.step('アウェイ席が見つからないページは WARNING を出して除く', async () => {
    const { tickets, logs } = await collectJLeague(scrapedMatch({ seats: ['ホーム自由席'] }));
    assertEquals(tickets, []);
    assertEquals(messages(logs)[1], 'WARNING: J-League detail page has no away seat types');
  });

  await t.step('試合日時が取れないときは WARNING を出し、一覧の試合日を使う', async () => {
    const { tickets, logs } = await collectJLeague(scrapedMatch({ matchDay: null }));
    assertEquals(tickets[0].matchDate, new Date('2027-02-14T00:00:00+09:00'));
    assertEquals(messages(logs)[1], 'WARNING: J-League detail page match date/time not found');
  });
});

const scheduleRow = (overrides: Partial<HiroshimaScheduleRow> = {}): HiroshimaScheduleRow => ({
  matchInfoHtml: '第33節<br><span>5.4</span> [火・祝]<br>14:00 K.O.',
  opponent: '浦和レッズ',
  generalSaleCell: { text: '4/2(金)12:00', rowspan: 1 },
  saleStatus: '販売開始前',
  ...overrides,
});

const collectHiroshima = (...rows: HiroshimaScheduleRow[]) =>
  captureLogs(() =>
    collectHiroshimaTickets({
      scrape: () => Promise.resolve(rows),
      parser: new HiroshimaDataParser(),
    })
  );

Deno.test('collectHiroshimaTickets', async (t) => {
  await t.step('浦和戦のチケットを作る', async () => {
    const { tickets, logs } = await collectHiroshima(
      scheduleRow({ opponent: 'ヴィッセル神戸' }),
      scheduleRow(),
    );

    assertEquals(tickets.length, 1);
    assertEquals(tickets[0].matchName, 'サンフレッチェ広島 vs 浦和レッズ');
    assertEquals(tickets[0].saleStatus, 'before_sale');
    assertEquals(tickets[0].ticketTypes, ['ビジター席']);
    assertEquals(messages(logs), [
      'INFO: Starting ticket collection',
      'INFO: Ticket collection completed',
    ]);
  });

  await t.step('日程表に行がなければ WARNING を出す', async () => {
    const { tickets, logs } = await collectHiroshima();
    assertEquals(tickets, []);
    assertEquals(messages(logs)[1], 'WARNING: Hiroshima schedule has no match rows');
  });

  await t.step('キックオフ時刻未定は INFO、情報の欠落は WARNING を出して除く', async () => {
    const { tickets, logs } = await collectHiroshima(
      scheduleRow({ matchInfoHtml: '<span>5.3</span> [月・祝]<br>キックオフ時刻未定' }),
      scheduleRow({ saleStatus: null }),
      scheduleRow({ matchInfoHtml: null }),
    );
    assertEquals(tickets, []);
    assertEquals(messages(logs).slice(1, 4), [
      'INFO: Skipping Urawa match with undecided kickoff time',
      'WARNING: Skipping Urawa match with missing information',
      'WARNING: Skipping Urawa match with missing information',
    ]);
  });
});
