import type { ElementHandle } from 'playwright';
import type { HiroshimaScheduleRow } from '@/domain/parsers/hiroshimaSchedule.ts';
import type { IPage } from '@/infrastructure/clients/PlaywrightClient.ts';
import type { HiroshimaSchedulePageConfig } from '@/infrastructure/services/scraping/sources/hiroshima/HiroshimaConfig.ts';

export class HiroshimaDataExtractor {
  constructor(private readonly config: HiroshimaSchedulePageConfig) {}

  async extractRows(page: IPage): Promise<HiroshimaScheduleRow[]> {
    const rows: HiroshimaScheduleRow[] = [];
    for (const rowElement of await this.findRows(page)) {
      rows.push({
        matchInfoHtml: await this.readMatchInfoHtml(rowElement),
        opponent: await this.readFirst(
          rowElement,
          this.config.selectors.opponent,
          (element) => element.getAttribute('alt'),
        ),
        generalSaleCell: await this.readGeneralSaleCell(rowElement),
        saleStatus: await this.readFirst(
          rowElement,
          this.config.selectors.ticketStatus,
          (element) => element.textContent(),
        ),
      });
    }
    return rows;
  }

  private async findRows(page: IPage): Promise<ElementHandle[]> {
    for (const selector of this.config.selectors.ticketContainer) {
      const elements = await page.$$(selector);
      if (elements.length > 0) return elements;
    }
    return [];
  }

  private async readMatchInfoHtml(row: ElementHandle): Promise<string | null> {
    const element = await row.$(this.config.selectors.matchInfo);
    return element && await element.innerHTML();
  }

  private async readGeneralSaleCell(
    row: ElementHandle,
  ): Promise<HiroshimaScheduleRow['generalSaleCell']> {
    const cell = await row.$(this.config.selectors.generalSale);
    return cell && {
      text: await cell.textContent() ?? '',
      rowspan: Number(await cell.getAttribute('rowspan')) || 1,
    };
  }

  private async readFirst(
    row: ElementHandle,
    selectors: string[],
    read: (element: ElementHandle) => Promise<string | null>,
  ): Promise<string | null> {
    for (const selector of selectors) {
      const element = await row.$(selector);
      const value = element && await read(element);
      if (value?.trim()) return value.trim();
    }
    return null;
  }
}
