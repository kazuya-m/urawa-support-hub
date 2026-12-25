import type { HiroshimaScheduleRow } from '@/domain/parsers/hiroshimaSchedule.ts';
import { openPage, type PageTimeouts, withBrowserPage } from './browserPage.ts';

const SCHEDULE_PAGE_URL = 'https://www.sanfrecce.co.jp/tickets/schedule';
const TIMEOUTS: PageTimeouts = { navigation: 30000, element: 5000 };

// 販売日の列（4〜7 列目）を rowspan で共有する後続行は、td が 4 つしかない
const SELECTORS = {
  rows: ['tr.cmn--btr', 'table tbody tr'],
  matchInfo: 'td:first-child p',
  opponent: ['td:nth-child(2) img', 'td:nth-child(2) .match--item--vsteam img'],
  generalSale: 'td:nth-child(7)',
  saleStatus: [
    'td:nth-child(8) span',
    'td:last-child span',
    'td:nth-child(8)',
    'td:last-child',
  ],
};

export function scrapeHiroshima(
  schedulePageUrl = SCHEDULE_PAGE_URL,
  timeouts = TIMEOUTS,
): Promise<HiroshimaScheduleRow[]> {
  return withBrowserPage(timeouts, async (page) => {
    await openPage(page, schedulePageUrl, SELECTORS.rows.join(', '));

    return await page.evaluate((selectors) => {
      const rows = selectors.rows
        .map((selector) => Array.from(document.querySelectorAll(selector)))
        .find((candidates) => candidates.length > 0) ?? [];

      return rows.map((row) => {
        const firstValue = (candidates: string[], read: (element: Element) => string | null) => {
          for (const selector of candidates) {
            const element = row.querySelector(selector);
            const value = element && read(element)?.trim();
            if (value) return value;
          }
          return null;
        };
        const generalSale = row.querySelector(selectors.generalSale);

        return {
          matchInfoHtml: row.querySelector(selectors.matchInfo)?.innerHTML ?? null,
          opponent: firstValue(selectors.opponent, (element) => element.getAttribute('alt')),
          generalSaleCell: generalSale && {
            text: generalSale.textContent ?? '',
            rowspan: Number(generalSale.getAttribute('rowspan')) || 1,
          },
          saleStatus: firstValue(selectors.saleStatus, (element) => element.textContent),
        };
      });
    }, SELECTORS);
  });
}
