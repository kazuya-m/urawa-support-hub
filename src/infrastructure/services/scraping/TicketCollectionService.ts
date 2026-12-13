import { Ticket } from '@/domain/entities/Ticket.ts';
import type { ISiteScrapingService } from './shared/interfaces/index.ts';
import { getErrorMessage, toErrorInfo } from '@/shared/utils/errorUtils.ts';
import { CloudLogger } from '@/shared/logging/CloudLogger.ts';
import { LogCategory } from '@/shared/logging/types.ts';
import { ErrorCodes } from '@/shared/errors/ErrorCodes.ts';

export type SiteCollectionResult =
  | { serviceName: string; status: 'success'; tickets: Ticket[] }
  | { serviceName: string; status: 'failed'; tickets: []; error: string };

/**
 * チケット収集サービス（DI対応リファクタリング版）
 * 複数のサイト固有スクレイピングサービスを統合
 */
export class TicketCollectionService {
  constructor(
    private readonly scrapingServices: ISiteScrapingService[],
  ) {}

  async collectAllTickets(): Promise<Ticket[]> {
    const results = await this.collectAllTicketsBySite();
    return results.flatMap((result) => result.tickets);
  }

  collectAllTicketsBySite(): Promise<SiteCollectionResult[]> {
    return Promise.all(
      this.scrapingServices.map(async (service): Promise<SiteCollectionResult> => {
        try {
          const tickets = await service.collectTickets();
          return { serviceName: service.serviceName, status: 'success', tickets };
        } catch (error) {
          CloudLogger.error('Scraping service failed', {
            category: LogCategory.TICKET_COLLECTION,
            context: {
              stage: 'individual_service_scraping',
            },
            metadata: {
              serviceName: service.serviceName,
            },
            error: toErrorInfo(error, ErrorCodes.SCRAPING_SERVICE_ERROR, true),
          });
          return {
            serviceName: service.serviceName,
            status: 'failed',
            tickets: [],
            error: getErrorMessage(error),
          };
        }
      }),
    );
  }
}
