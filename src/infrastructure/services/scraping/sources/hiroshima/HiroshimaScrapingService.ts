import { Ticket } from '@/domain/entities/Ticket.ts';
import {
  type HiroshimaSkippedMatch,
  listUrawaMatches,
} from '@/domain/parsers/hiroshimaSchedule.ts';
import { ISiteScrapingService } from '@/infrastructure/services/scraping/shared/interfaces/index.ts';
import type { IPage } from '@/infrastructure/clients/PlaywrightClient.ts';
import { HIROSHIMA_SCRAPING_CONFIG } from '@/infrastructure/services/scraping/sources/hiroshima/HiroshimaConfig.ts';
import { HiroshimaDataExtractor } from './extractor/HiroshimaDataExtractor.ts';
import { HiroshimaDataParser } from './parser/HiroshimaDataParser.ts';
import type { BrowserManager } from '@/infrastructure/services/scraping/shared/BrowserManager.ts';
import { CloudLogger } from '@/shared/logging/CloudLogger.ts';
import { LogCategory } from '@/shared/logging/types.ts';

/**
 * サンフレッチェ広島公式サイトスクレイピングサービス
 * 浦和レッズのアウェイチケット情報を取得
 */
export class HiroshimaScrapingService implements ISiteScrapingService {
  readonly serviceName = 'Hiroshima';

  private readonly dataExtractor: HiroshimaDataExtractor;
  private readonly dataParser: HiroshimaDataParser;
  private readonly browserManager: BrowserManager;

  constructor(browserManager: BrowserManager) {
    this.dataExtractor = new HiroshimaDataExtractor(
      HIROSHIMA_SCRAPING_CONFIG.schedulePageConfig,
    );
    this.dataParser = new HiroshimaDataParser();
    this.browserManager = browserManager;
  }

  async collectTickets(): Promise<Ticket[]> {
    CloudLogger.info('Starting ticket collection', {
      category: LogCategory.TICKET_COLLECTION,
      context: {
        stage: 'service_start',
      },
      metadata: {
        source: 'hiroshima',
      },
    });

    await this.browserManager.launch(HIROSHIMA_SCRAPING_CONFIG.timeouts.pageLoad);
    try {
      const page = await this.browserManager.createPage(
        HIROSHIMA_SCRAPING_CONFIG.timeouts.elementWait,
      );
      await this.configurePage(page);

      // サンフレッチェ広島公式サイトのスケジュールページにアクセス
      await this.browserManager.navigateToPage(page, HIROSHIMA_SCRAPING_CONFIG.baseUrl);

      // ページコンテンツの読み込みを待つ
      await this.waitForContent(page);

      const rows = await this.dataExtractor.extractRows(page);
      if (rows.length === 0) {
        CloudLogger.warning('Hiroshima schedule has no match rows', this.extractionLogPayload());
      }

      const { matches, skipped } = listUrawaMatches(rows);
      skipped.forEach((match) => this.logSkippedMatch(match));

      const tickets = await this.dataParser.parseMultipleToTickets(matches);

      CloudLogger.info('Ticket collection completed', {
        category: LogCategory.TICKET_COLLECTION,
        context: {
          stage: 'service_complete',
        },
        metadata: {
          source: 'hiroshima',
          totalCollected: tickets.length,
        },
      });

      return tickets;
    } finally {
      await this.browserManager.close();
    }
  }

  private logSkippedMatch({ reason, matchDate }: HiroshimaSkippedMatch): void {
    if (reason === 'kickoff_undecided') {
      CloudLogger.info(
        'Skipping Urawa match with undecided kickoff time',
        this.extractionLogPayload({ matchDate }),
      );
      return;
    }
    CloudLogger.warning(
      'Skipping Urawa match with missing information',
      this.extractionLogPayload({ reason, matchDate }),
    );
  }

  private extractionLogPayload(metadata: Record<string, unknown> = {}) {
    return {
      category: LogCategory.TICKET_COLLECTION,
      context: { stage: 'data_extraction' },
      metadata: { source: 'hiroshima', ...metadata },
    };
  }

  private async configurePage(page: IPage): Promise<void> {
    // 日本語環境でアクセス
    await page.setExtraHTTPHeaders({
      'Accept-Language': 'ja-JP,ja;q=0.9,en;q=0.8',
    });

    // ビューポートサイズを設定
    await page.setViewportSize({ width: 1280, height: 720 });
  }

  private async waitForContent(page: IPage): Promise<void> {
    // テーブルコンテンツの読み込みを待つ
    try {
      await this.browserManager.waitForContent(
        page,
        HIROSHIMA_SCRAPING_CONFIG.schedulePageConfig.selectors.ticketContainer,
        3000,
      );
    } catch {
      // タイムアウトしても続行（コンテンツが存在しない可能性）
    }
  }
}
