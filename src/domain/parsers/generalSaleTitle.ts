const GENERAL_SALE_KEYWORDS = ['一般発売', '一般販売', '一般価格販売'];
const PRESALE_KEYWORD = '先行';

export function isGeneralSaleTitle(title: string): boolean {
  return !title.includes(PRESALE_KEYWORD) &&
    GENERAL_SALE_KEYWORDS.some((keyword) => title.includes(keyword));
}
