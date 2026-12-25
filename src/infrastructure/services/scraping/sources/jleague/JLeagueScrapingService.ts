import { Ticket } from '@/domain/entities/Ticket.ts';
import { ISiteScrapingService } from '@/infrastructure/services/scraping/shared/interfaces/index.ts';
import { JLeagueRawTicketData } from './types/JLeagueTypes.ts';
import {
  interpretJLeagueDetailPage,
  type JLeagueDetailPage,
  type JLeagueSeatSection,
} from '@/domain/parsers/jleagueDetailPage.ts';
import type { IPage } from '@/infrastructure/clients/PlaywrightClient.ts';
import { J_LEAGUE_SCRAPING_CONFIG } from '@/infrastructure/services/scraping/sources/jleague/JLeagueConfig.ts';
import { JLeagueDataExtractor } from './extractor/JLeagueDataExtractor.ts';
import { JLeagueDataParser } from './parser/JLeagueDataParser.ts';
import type { BrowserManager } from '@/infrastructure/services/scraping/shared/BrowserManager.ts';
import { CloudLogger } from '@/shared/logging/CloudLogger.ts';
import { LogCategory } from '@/shared/logging/types.ts';
import { getErrorMessage } from '@/shared/utils/errorUtils.ts';

/**
 * J-League統合スクレイピングサービス
 */
export class JLeagueScrapingService implements ISiteScrapingService {
  readonly serviceName = 'J-League';

  private readonly dataExtractor: JLeagueDataExtractor;
  private readonly dataParser: JLeagueDataParser;
  private readonly browserManager: BrowserManager;

  constructor(browserManager: BrowserManager) {
    this.dataExtractor = new JLeagueDataExtractor(
      J_LEAGUE_SCRAPING_CONFIG.listPage,
      J_LEAGUE_SCRAPING_CONFIG.detailBaseUrl,
    );
    this.dataParser = new JLeagueDataParser();
    this.browserManager = browserManager;
  }

  async collectTickets(): Promise<Ticket[]> {
    CloudLogger.info('Starting ticket collection', {
      category: LogCategory.TICKET_COLLECTION,
      context: {
        stage: 'service_start',
      },
      metadata: {
        source: 'jleague',
      },
    });

    await this.browserManager.launch(J_LEAGUE_SCRAPING_CONFIG.timeouts.pageLoad);
    try {
      const page = await this.browserManager.createPage(
        J_LEAGUE_SCRAPING_CONFIG.timeouts.elementWait,
      );
      await this.configurePage(page);

      // J-Leagueサイトにアクセス
      await this.browserManager.navigateToPage(page, J_LEAGUE_SCRAPING_CONFIG.baseUrl);

      await this.waitForTicketContent(page);

      // 一覧ページで基本情報を取得
      const basicTickets = await this.dataExtractor.extractTickets(page);
      this.logExtractionWarnings(this.dataExtractor.getAndClearWarnings());

      // 詳細ページで情報を補強
      const detailedTickets = await this.enrichWithDetailedInfo(page, basicTickets);

      // 統一されたTicket[]に変換
      const tickets = await this.dataParser.parseMultipleToTickets(detailedTickets);

      CloudLogger.info('Ticket collection completed', {
        category: LogCategory.TICKET_COLLECTION,
        context: {
          stage: 'service_complete',
        },
        metadata: {
          source: 'jleague',
          totalCollected: tickets.length,
          listed: basicTickets.length,
        },
      });

      return tickets;
    } finally {
      await this.browserManager.close();
    }
  }

  private async configurePage(page: IPage): Promise<void> {
    await page.setExtraHTTPHeaders({
      'Accept-Language': 'ja-JP,ja;q=0.9,en;q=0.8',
    });

    await page.setViewportSize({ width: 1280, height: 720 });
  }

  private async waitForTicketContent(page: IPage): Promise<void> {
    await this.browserManager.waitForContent(
      page,
      J_LEAGUE_SCRAPING_CONFIG.listPage.selectors.ticketContainer,
      3000,
    );
  }

  private async enrichWithDetailedInfo(
    page: IPage,
    basicTickets: JLeagueRawTicketData[],
  ): Promise<JLeagueRawTicketData[]> {
    const awayTickets: JLeagueRawTicketData[] = [];
    let failedDetailPages = 0;

    for (const ticket of basicTickets) {
      if (!ticket.ticketUrl) {
        continue;
      }

      try {
        await this.browserManager.navigateToPage(page, ticket.ticketUrl);
        const detail = interpretJLeagueDetailPage(
          await this.readDetailPage(page),
          ticket.matchName,
        );

        if (detail.verdict === 'excluded') {
          CloudLogger.info(
            'J-League detail page is excluded (VIP, parking or other special seats)',
            this.detailLogPayload(detail.matchName, ticket.ticketUrl),
          );
          continue;
        }
        if (detail.verdict === 'no_away_seats') {
          CloudLogger.warning(
            'J-League detail page has no away seat types',
            this.detailLogPayload(detail.matchName, ticket.ticketUrl),
          );
          continue;
        }
        if (!detail.matchDateTime) {
          CloudLogger.warning(
            'J-League detail page match date/time not found',
            this.detailLogPayload(detail.matchName, ticket.ticketUrl),
          );
        }

        awayTickets.push({
          ...ticket,
          matchName: detail.matchName,
          enhancedMatchDateTime: detail.matchDateTime,
          competition: detail.competition,
          saleDate: detail.generalSaleDate,
          ticketTypes: detail.awaySeatTypes,
        });
      } catch (error) {
        failedDetailPages++;
        CloudLogger.warning('Failed to load J-League detail page', {
          category: LogCategory.TICKET_COLLECTION,
          context: { stage: 'detail_page' },
          metadata: { source: 'jleague', matchName: ticket.matchName, ticketUrl: ticket.ticketUrl },
          error: { message: getErrorMessage(error) },
        });
      }
    }

    if (basicTickets.length > 0 && failedDetailPages === basicTickets.length) {
      throw new Error(`All J-League detail pages failed to load (${failedDetailPages} pages)`);
    }

    return awayTickets;
  }

  private logExtractionWarnings(warnings: string[]): void {
    if (warnings.length === 0) return;
    CloudLogger.warning('J-League list extraction warnings', {
      category: LogCategory.TICKET_COLLECTION,
      context: { stage: 'data_extraction' },
      metadata: { source: 'jleague', warnings },
    });
  }

  private detailLogPayload(matchName: string, ticketUrl: string) {
    return {
      category: LogCategory.TICKET_COLLECTION,
      context: { stage: 'detail_page' },
      metadata: { source: 'jleague', matchName, ticketUrl },
    };
  }

  private async readDetailPage(page: IPage): Promise<JLeagueDetailPage> {
    const { selectors } = J_LEAGUE_SCRAPING_CONFIG.detailPage;
    const dateTime = await page.$(selectors.matchDateTime);

    const seatSections: JLeagueSeatSection[] = [];
    for (const listWrap of await page.$$(selectors.listWrap)) {
      const schedules = [];
      for (const item of await listWrap.$$(selectors.infoScheduleItem)) {
        schedules.push({
          title: await this.readText(item, selectors.scheduleItemTitle) ?? '',
          date: await this.readText(item, selectors.scheduleItemDate) ?? '',
        });
      }
      seatSections.push({
        seatType: await this.readText(listWrap, selectors.ticketType) ?? '',
        schedules,
      });
    }

    return {
      title: await this.readText(page, selectors.matchNameAndCompetition),
      matchDay: dateTime && await this.readText(dateTime, selectors.dateElement),
      kickoffTime: dateTime && await this.readText(dateTime, selectors.timeElement),
      seatSections,
    };
  }

  private async readText(parent: Pick<IPage, '$'>, selector: string): Promise<string | null> {
    const element = await parent.$(selector);
    return element && await element.textContent();
  }
}
