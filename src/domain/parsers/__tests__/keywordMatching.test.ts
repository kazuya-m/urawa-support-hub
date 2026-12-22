import { assertEquals } from 'std/assert/mod.ts';
import { includesAnyKeyword } from '../keywordMatching.ts';

Deno.test('includesAnyKeyword', async (t) => {
  const cases: [string, string[], boolean][] = [
    ['ＶＩＰシート', ['VIP'], true],
    ['vipシート', ['VIP'], true],
    ['ＡＷＡＹ指定席', ['away'], true],
    ['ＭＩＸ指定席', ['mix'], true],
    ['ｱｳｪｲ指定席', ['アウェイ'], true],
    ['VIPシート', ['ＶＩＰ'], true],
    ['ホーム自由席', ['VIP', 'アウェイ'], false],
    ['', ['VIP'], false],
  ];
  for (const [text, keywords, expected] of cases) {
    await t.step(`「${text}」と ${keywords.join('・')} → ${expected}`, () => {
      assertEquals(includesAnyKeyword(text, keywords), expected);
    });
  }
});
