import { assertEquals } from 'std/assert/mod.ts';
import {
  allDetailPagesFailed,
  countExclusions,
  findExclusionReason,
} from '../JLeagueTicketFilter.ts';

Deno.test('findExclusionReason', async (t) => {
  const detail = (ticketTypes: string[], listWrapCount = ticketTypes.length) => ({
    listWrapCount,
    ticketTypes,
  });

  await t.step('アウェイ席があれば除外しない', () => {
    assertEquals(findExclusionReason('FC東京 vs 浦和レッズ', detail(['ビジター自由席'])), null);
  });

  await t.step('詳細ページを取得できなければ detail_failed', () => {
    assertEquals(findExclusionReason('FC東京 vs 浦和レッズ', null), 'detail_failed');
  });

  await t.step('席種の一覧（.list-wrap）が 0 件なら detail_structure_mismatch', () => {
    assertEquals(
      findExclusionReason('FC東京 vs 浦和レッズ', detail([], 0)),
      'detail_structure_mismatch',
    );
  });

  await t.step('試合名に特別なキーワードがあれば special_match_name', () => {
    assertEquals(
      findExclusionReason('駐車券 FC東京 vs 浦和レッズ', detail(['ビジター自由席'])),
      'special_match_name',
    );
  });

  await t.step('試合名に特別なキーワードがあれば、席種の一覧がなくても special_match_name', () => {
    assertEquals(
      findExclusionReason('駐車券 FC東京 vs 浦和レッズ', detail([], 0)),
      'special_match_name',
    );
  });

  await t.step('席種の一覧はあるがアウェイ席がなければ no_away_seat', () => {
    assertEquals(findExclusionReason('FC東京 vs 浦和レッズ', detail([], 3)), 'no_away_seat');
  });

  await t.step('アウェイ席が特別席だけなら no_away_seat', () => {
    assertEquals(
      findExclusionReason('FC東京 vs 浦和レッズ', detail(['ビジター車椅子席'])),
      'no_away_seat',
    );
  });
});

Deno.test('countExclusions', () => {
  assertEquals(
    countExclusions([null, 'detail_failed', 'no_away_seat', 'no_away_seat']),
    {
      detail_failed: 1,
      detail_structure_mismatch: 0,
      special_match_name: 0,
      no_away_seat: 2,
    },
  );
});

Deno.test('allDetailPagesFailed', async (t) => {
  await t.step('詳細ページを見ていなければ false', () => {
    assertEquals(allDetailPagesFailed([]), false);
  });

  await t.step('すべて読み込みに失敗していれば true', () => {
    assertEquals(allDetailPagesFailed(['detail_failed', 'detail_failed']), true);
  });

  await t.step('構造の不一致は読み込みの失敗に数えない', () => {
    assertEquals(allDetailPagesFailed(['detail_failed', 'detail_structure_mismatch']), false);
  });

  await t.step('1 件でも詳細ページを読めていれば false', () => {
    assertEquals(allDetailPagesFailed(['detail_failed', null]), false);
  });
});
