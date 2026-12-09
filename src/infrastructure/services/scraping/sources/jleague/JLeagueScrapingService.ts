import { Ticket } from '@/domain/entities/Ticket.ts';
import { ISiteScrapingService } from '@/infrastructure/services/scraping/shared/interfaces/index.ts';
import { JLeagueRawTicketData } from './types/JLeagueTypes.ts';
import type { IPage } from '@/infrastructure/clients/PlaywrightClient.ts';
import { J_LEAGUE_SCRAPING_CONFIG } from '@/infrastructure/services/scraping/sources/jleague/JLeagueConfig.ts';
import { JLeagueDataExtractor } from './extractor/JLeagueDataExtractor.ts';
import { JLeagueDataParser } from './parser/JLeagueDataParser.ts';
import type { BrowserManager } from '@/infrastructure/services/scraping/shared/BrowserManager.ts';
import { CloudLogger } from '@/shared/logging/CloudLogger.ts';
import { LogCategory } from '@/shared/logging/types.ts';
import { getErrorMessage } from '@/shared/utils/errorUtils.ts';
import {
  allDetailPagesFailed,
  countExclusions,
  findExclusionReason,
  type JLeagueDetailPageResult,
  type JLeagueExclusionReason,
} from './JLeagueTicketFilter.ts';

type MatchDateTimeIssue = 'element_not_found' | 'date_or_time_missing' | 'extraction_error';

interface DetailPageInfo extends JLeagueDetailPageResult {
  saleDate: string | null;
  enhancedMatchName?: string;
  competition?: string;
  enhancedMatchDateTime?: string;
  matchDateTimeIssue?: MatchDateTimeIssue;
}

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

      const basicTickets = await this.dataExtractor.extractTickets(page);
      const extractionWarnings = this.dataExtractor.getAndClearWarnings();
      this.logExtractionWarnings(extractionWarnings);
      if (basicTickets.length === 0 && extractionWarnings.length === 0) {
        await this.logTicketListNotFound(page);
      }

      const { tickets: detailedTickets, reasons } = await this.enrichWithDetailedInfo(
        page,
        basicTickets,
      );

      if (allDetailPagesFailed(reasons)) {
        throw new Error(`All J-League detail pages failed to load (${reasons.length} pages)`);
      }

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
          excluded: {
            ...countExclusions(reasons),
            parse_failed: detailedTickets.length - tickets.length,
          },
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

  private logExtractionWarnings(warnings: string[]): void {
    if (warnings.length === 0) return;
    CloudLogger.warning('J-League list extraction warnings', {
      category: LogCategory.TICKET_COLLECTION,
      context: { stage: 'data_extraction' },
      metadata: { source: 'jleague', count: warnings.length, warnings },
    });
  }

  private async logTicketListNotFound(page: IPage): Promise<void> {
    let awayTabFound = false;
    for (const selector of J_LEAGUE_SCRAPING_CONFIG.listPage.selectors.awayTab) {
      if (await page.$(selector).catch(() => null)) {
        awayTabFound = true;
        break;
      }
    }
    CloudLogger.warning('Ticket list not found', {
      category: LogCategory.TICKET_COLLECTION,
      context: { stage: 'list_page' },
      metadata: { source: 'jleague', awayTabFound },
    });
  }

  private async enrichWithDetailedInfo(
    page: IPage,
    basicTickets: JLeagueRawTicketData[],
  ): Promise<{ tickets: JLeagueRawTicketData[]; reasons: (JLeagueExclusionReason | null)[] }> {
    const tickets: JLeagueRawTicketData[] = [];
    const reasons: (JLeagueExclusionReason | null)[] = [];

    for (const ticket of basicTickets) {
      if (!ticket.ticketUrl) {
        continue;
      }

      let detailInfo: DetailPageInfo | null = null;
      try {
        await this.browserManager.navigateToPage(page, ticket.ticketUrl);
        detailInfo = await this.extractTicketDetailsFromPage(page);
      } catch (error) {
        CloudLogger.warning('Failed to load J-League detail page', {
          category: LogCategory.TICKET_COLLECTION,
          context: { stage: 'detail_page' },
          metadata: { source: 'jleague', matchName: ticket.matchName, ticketUrl: ticket.ticketUrl },
          error: { message: getErrorMessage(error) },
        });
      }

      const reason = findExclusionReason(
        detailInfo?.enhancedMatchName || ticket.matchName,
        detailInfo,
      );
      reasons.push(reason);

      if (reason === 'detail_structure_mismatch') {
        CloudLogger.warning('J-League detail page has no seat list', {
          category: LogCategory.TICKET_COLLECTION,
          context: { stage: 'detail_page' },
          metadata: { source: 'jleague', matchName: ticket.matchName, ticketUrl: ticket.ticketUrl },
        });
      }

      if (reason || !detailInfo) {
        continue;
      }

      if (detailInfo.matchDateTimeIssue) {
        CloudLogger.warning('J-League detail page match date/time not found', {
          category: LogCategory.TICKET_COLLECTION,
          context: { stage: 'detail_page' },
          metadata: {
            source: 'jleague',
            matchName: ticket.matchName,
            ticketUrl: ticket.ticketUrl,
            reason: detailInfo.matchDateTimeIssue,
            fallback: ticket.matchDate ? 'list_page_date' : 'reference_date',
          },
        });
      }

      tickets.push({
        ...ticket,
        matchName: detailInfo.enhancedMatchName || ticket.matchName,
        enhancedMatchDateTime: detailInfo.enhancedMatchDateTime,
        competition: detailInfo.competition,
        saleDate: detailInfo.saleDate || undefined,
        ticketTypes: detailInfo.ticketTypes,
      });
    }

    return { tickets, reasons };
  }

  private async extractTicketDetailsFromPage(page: IPage): Promise<DetailPageInfo> {
    const ticketTypes: string[] = [];
    let saleDate: string | null = null;
    let enhancedMatchName: string | undefined;
    let competition: string | undefined;
    let enhancedMatchDateTime: string | undefined;
    let matchDateTimeIssue: MatchDateTimeIssue | undefined;

    try {
      // 試合名と大会名を取得
      const matchNameElement = await page.$(
        J_LEAGUE_SCRAPING_CONFIG.detailPage.selectors.matchNameAndCompetition,
      );
      if (matchNameElement) {
        const fullText = await matchNameElement.textContent();
        if (fullText?.trim()) {
          const parts = fullText.trim().split('　');
          if (parts[0]?.trim()) {
            enhancedMatchName = parts[0].trim();
          }
          if (parts[1]?.trim()) {
            competition = parts[1].trim();
          }
        }
      }
    } catch (_error) {
      // matchName/competition抽出に失敗した場合のフォールバック処理
    }

    try {
      // 統合日時情報を取得
      const dateTimeElement = await page.$(
        J_LEAGUE_SCRAPING_CONFIG.detailPage.selectors.matchDateTime,
      );
      if (dateTimeElement) {
        // 日付要素（.day）と時刻要素（.time）を個別に取得
        const dateElement = await dateTimeElement.$(
          J_LEAGUE_SCRAPING_CONFIG.detailPage.selectors.dateElement,
        );
        const timeElement = await dateTimeElement.$(
          J_LEAGUE_SCRAPING_CONFIG.detailPage.selectors.timeElement,
        );

        const dateText = dateElement ? await dateElement.textContent() : null;
        const timeText = timeElement ? await timeElement.textContent() : null;

        if (dateText?.trim() && timeText?.trim()) {
          enhancedMatchDateTime = `${dateText.trim()} ${timeText.trim()}`;
        } else {
          matchDateTimeIssue = 'date_or_time_missing';
        }
      } else {
        matchDateTimeIssue = 'element_not_found';
      }
    } catch (_error) {
      matchDateTimeIssue = 'extraction_error';
    }

    // 新DOM構造: .list-wrap コンテナから座席種別と発売日時を取得
    const listWraps = await page.$$(
      J_LEAGUE_SCRAPING_CONFIG.detailPage.selectors.listWrap,
    );

    for (const listWrap of listWraps) {
      try {
        // 座席種別を取得（.list-items-cts-desc h5）
        const ticketTypeElement = await listWrap.$(
          J_LEAGUE_SCRAPING_CONFIG.detailPage.selectors.ticketType,
        );
        const ticketTypeName = ticketTypeElement ? await ticketTypeElement.textContent() : null;

        if (!ticketTypeName?.trim()) {
          continue;
        }

        const trimmedTicketType = ticketTypeName.trim();

        // アウェイキーワードでフィルタリング
        const isVisitorSection = J_LEAGUE_SCRAPING_CONFIG.awayKeywords.some((keyword: string) =>
          trimmedTicketType.toLowerCase().includes(keyword.toLowerCase())
        );

        if (isVisitorSection) {
          ticketTypes.push(trimmedTicketType);

          // まだ発売日時を取得していない場合、一般発売の日時を取得
          if (!saleDate) {
            const scheduleItems = await listWrap.$$(
              J_LEAGUE_SCRAPING_CONFIG.detailPage.selectors.infoScheduleItem,
            );

            for (const item of scheduleItems) {
              const titleElement = await item.$(
                J_LEAGUE_SCRAPING_CONFIG.detailPage.selectors.scheduleItemTitle,
              );
              const title = titleElement ? await titleElement.textContent() : '';

              // 一般発売のみを対象（先行販売は除外）
              if (title?.includes('一般発売') || title?.includes('一般販売')) {
                const dateElement = await item.$(
                  J_LEAGUE_SCRAPING_CONFIG.detailPage.selectors.scheduleItemDate,
                );
                const dateText = dateElement ? await dateElement.textContent() : null;

                if (dateText?.trim()) {
                  saleDate = dateText.trim();
                  break;
                }
              }
            }
          }
        }
      } catch {
        continue;
      }
    }

    return {
      saleDate,
      ticketTypes,
      listWrapCount: listWraps.length,
      enhancedMatchName,
      competition,
      enhancedMatchDateTime,
      matchDateTimeIssue,
    };
  }
}
