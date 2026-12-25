import { assertEquals } from 'std/assert/mod.ts';
import {
  HIROSHIMA_HOME_STADIUM,
  type HiroshimaScheduleRow,
  listUrawaMatches,
} from '../hiroshimaSchedule.ts';

const matchInfo = (date: string) =>
  `2026/27明治安田J1リーグ第33節<br>\n 2027年<br><span class="font-weight-bold">${date}</span> [日]<br>14:00 K.O. `;

const row = (overrides: Partial<HiroshimaScheduleRow> = {}): HiroshimaScheduleRow => ({
  matchInfoHtml: matchInfo('5.4'),
  opponent: '浦和レッズ',
  generalSaleCell: null,
  saleStatus: '販売開始前',
  ...overrides,
});

const saleCell = (text: string, rowspan = 1) => ({ text, rowspan });

Deno.test('listUrawaMatches - 浦和戦の行を取り出す', async (t) => {
  await t.step('試合日・時刻・販売状況・販売日を返し、固定の会場・席種・URL を付ける', () => {
    assertEquals(listUrawaMatches([row({ generalSaleCell: saleCell(' 4/2(金)12:00 ') })]), {
      matches: [{
        matchDate: '5.4',
        matchTime: '14:00',
        opponent: '浦和レッズ',
        venue: 'エディオンピースウイング広島',
        saleStatus: '販売開始前',
        saleDate: '4/2(金)12:00',
        ticketUrl: 'https://ticket.sanfrecce.co.jp/',
        ticketTypes: ['ビジター席'],
      }],
      skipped: [],
    });
  });

  await t.step('浦和戦以外の行と、対戦相手のない行は対象にしない', () => {
    const rows = [row({ opponent: 'ヴィッセル神戸' }), row({ opponent: null })];
    assertEquals(listUrawaMatches(rows), { matches: [], skipped: [] });
  });

  await t.step('行がなければ空', () => {
    assertEquals(listUrawaMatches([]), { matches: [], skipped: [] });
  });

  await t.step('時刻に空白があってもなくても取得する', () => {
    const times = ['19:15 K.O.', '19:15K.O.'].map((time) =>
      listUrawaMatches([row({ matchInfoHtml: `第1節<br><span>8.8</span> [土]<br>${time}` })])
        .matches[0].matchTime
    );
    assertEquals(times, ['19:15', '19:15']);
  });

  await t.step('会場の行があればそれを使い、なければホームスタジアムにする', () => {
    const html = '第1節<br><span>8.8</span> [土]<br>19:15 K.O.<br>広島スタジアム（仮）';
    const { matches } = listUrawaMatches([row({ matchInfoHtml: html }), row()]);
    assertEquals(matches.map((match) => match.venue), [
      '広島スタジアム（仮）',
      HIROSHIMA_HOME_STADIUM,
    ]);
  });
});

Deno.test('listUrawaMatches - 販売日の列の共有（rowspan）', async (t) => {
  const others = (generalSaleCell: HiroshimaScheduleRow['generalSaleCell'] = null) =>
    row({ opponent: 'ヴィッセル神戸', generalSaleCell });
  const saleDatesOf = (rows: HiroshimaScheduleRow[]) =>
    listUrawaMatches(rows).matches.map((match) => match.saleDate);

  await t.step('後続行は、グループの先頭行の販売日を引き継ぐ', () => {
    assertEquals(saleDatesOf([others(saleCell('10/23(金)12:00', 3)), others(), row()]), [
      '10/23(金)12:00',
    ]);
  });

  await t.step('rowspan の範囲を過ぎた行は販売日なし', () => {
    assertEquals(saleDatesOf([others(saleCell('10/23(金)12:00', 2)), others(), row()]), [
      undefined,
    ]);
  });

  await t.step('rowspan のない行の販売日は、後続行に引き継がない', () => {
    assertEquals(saleDatesOf([others(saleCell('8/7(金)12:00')), row()]), [undefined]);
  });

  await t.step('自分の列があれば、前のグループより優先する', () => {
    assertEquals(
      saleDatesOf([others(saleCell('8/7(金)12:00', 2)), row({ generalSaleCell: saleCell('') })]),
      [undefined],
    );
  });
});

Deno.test('listUrawaMatches - 取得しない浦和戦は理由を返す', async (t) => {
  await t.step('キックオフ時刻未定', () => {
    const html =
      '第33節<br> 2027年<span>5.3</span> [月・祝]<br>or <span>4</span> [火・祝]</span><br>キックオフ時刻未定 ';
    assertEquals(listUrawaMatches([row({ matchInfoHtml: html })]), {
      matches: [],
      skipped: [{ reason: 'kickoff_undecided', matchDate: '5.3' }],
    });
  });

  await t.step('試合日が取れない', () => {
    assertEquals(listUrawaMatches([row({ matchInfoHtml: null })]), {
      matches: [],
      skipped: [{ reason: 'match_date_missing' }],
    });
  });

  await t.step('販売状況が取れない', () => {
    assertEquals(listUrawaMatches([row({ saleStatus: ' ' })]), {
      matches: [],
      skipped: [{ reason: 'sale_status_missing', matchDate: '5.4' }],
    });
  });
});
