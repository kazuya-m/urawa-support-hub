const GENERAL_SALE_KEYWORDS = ['一般発売', '一般販売', '一般価格販売'];

export function isGeneralSaleTitle(title: string): boolean {
  return GENERAL_SALE_KEYWORDS.some((keyword) => title.includes(keyword));
}
