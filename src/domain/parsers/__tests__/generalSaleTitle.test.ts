import { assertEquals } from 'std/assert/mod.ts';
import { isGeneralSaleTitle } from '../generalSaleTitle.ts';

Deno.test('isGeneralSaleTitle', async (t) => {
  const cases: [string, boolean][] = [
    ['一般発売／ＱＲチケット（Ｊチケ）', true],
    ['■《変動》一般発売／店頭発券（Ｊチケ）', true],
    ['一般販売', true],
    ['【ＱＲ発券】一般価格販売', true],
    ['【セブン-イレブン発券】一般価格販売', true],
    ['【セブン-イレブン発券】セブン-イレブン先行', false],
    ['【ＱＲ発券】ファンクラブ割引販売', false],
    ['【ＱＲ発券】プラチナ／ファンクラブ先行販売', false],
    ['会員先行（一般価格販売）', false],
    ['【先行】一般発売／ＱＲチケット', false],
    ['', false],
  ];
  for (const [title, expected] of cases) {
    await t.step(`「${title}」→ ${expected}`, () => {
      assertEquals(isGeneralSaleTitle(title), expected);
    });
  }
});
