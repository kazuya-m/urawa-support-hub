import type { Ticket } from '@/domain/entities/Ticket.ts';
import {
  type HiroshimaScheduleRow,
  type HiroshimaSkippedMatch,
  listUrawaMatches,
} from '@/domain/parsers/hiroshimaSchedule.ts';
import { interpretJLeagueDetailPage } from '@/domain/parsers/jleagueDetailPage.ts';
import type { JLeagueScrapedMatch, JLeagueScrapeResult } from '@/infra/scrapers/scrapeJLeague.ts';
import type { HiroshimaDataParser } from '@/infrastructure/services/scraping/sources/hiroshima/parser/HiroshimaDataParser.ts';
import type { JLeagueDataParser } from '@/infrastructure/services/scraping/sources/jleague/parser/JLeagueDataParser.ts';
import type { JLeagueRawTicketData } from '@/infrastructure/services/scraping/sources/jleague/types/JLeagueTypes.ts';
import { CloudLogger } from '@/shared/logging/CloudLogger.ts';
import { LogCategory } from '@/shared/logging/types.ts';

export interface CollectJLeagueTicketsDeps {
  scrape: () => Promise<JLeagueScrapeResult>;
  parser: Pick<JLeagueDataParser, 'parseMultipleToTickets'>;
  now: () => Date;
}

export interface CollectHiroshimaTicketsDeps {
  scrape: () => Promise<HiroshimaScheduleRow[]>;
  parser: Pick<HiroshimaDataParser, 'parseMultipleToTickets'>;
}

export async function collectJLeagueTickets(deps: CollectJLeagueTicketsDeps): Promise<Ticket[]> {
  CloudLogger.info('Starting ticket collection', logPayload('jleague', 'service_start'));

  const { listedCount, matches } = await deps.scrape();
  const now = deps.now();
  const awayMatches = matches.flatMap((match) => toAwayMatch(match, now) ?? []);
  const tickets = await deps.parser.parseMultipleToTickets(awayMatches, now);

  CloudLogger.info(
    'Ticket collection completed',
    logPayload('jleague', 'service_complete', {
      totalCollected: tickets.length,
      listed: listedCount,
    }),
  );
  return tickets;
}

export async function collectHiroshimaTickets(
  deps: CollectHiroshimaTicketsDeps,
): Promise<Ticket[]> {
  CloudLogger.info('Starting ticket collection', logPayload('hiroshima', 'service_start'));

  const rows = await deps.scrape();
  if (rows.length === 0) {
    CloudLogger.warning(
      'Hiroshima schedule has no match rows',
      logPayload('hiroshima', 'data_extraction'),
    );
  }
  const { matches, skipped } = listUrawaMatches(rows);
  skipped.forEach(logSkippedMatch);
  const tickets = await deps.parser.parseMultipleToTickets(matches);

  CloudLogger.info(
    'Ticket collection completed',
    logPayload('hiroshima', 'service_complete', { totalCollected: tickets.length }),
  );
  return tickets;
}

function toAwayMatch(
  { listed, detailPage }: JLeagueScrapedMatch,
  scrapedAt: Date,
): JLeagueRawTicketData | null {
  const detail = interpretJLeagueDetailPage(detailPage, listed.matchName);
  const payload = logPayload('jleague', 'detail_page', {
    matchName: detail.matchName,
    pageTitle: detailPage.title?.trim(),
    ticketUrl: listed.ticketUrl,
  });

  if (detail.verdict === 'excluded') {
    CloudLogger.info(
      'J-League detail page is excluded (VIP, parking or other special seats)',
      payload,
    );
    return null;
  }
  if (detail.verdict === 'no_away_seats') {
    CloudLogger.warning('J-League detail page has no away seat types', payload);
    return null;
  }
  if (!detail.matchDateTime) {
    CloudLogger.warning('J-League detail page match date/time not found', payload);
  }

  return {
    matchName: detail.matchName,
    matchDate: listed.matchDate,
    venue: listed.venue,
    ticketUrl: listed.ticketUrl,
    scrapedAt,
    saleStatusText: listed.saleStatus ?? undefined,
    enhancedMatchDateTime: detail.matchDateTime,
    competition: detail.competition,
    saleDate: detail.generalSaleDate,
    ticketTypes: detail.awaySeatTypes,
  };
}

function logSkippedMatch({ reason, matchDate }: HiroshimaSkippedMatch): void {
  if (reason === 'kickoff_undecided') {
    CloudLogger.info(
      'Skipping Urawa match with undecided kickoff time',
      logPayload('hiroshima', 'data_extraction', { matchDate }),
    );
    return;
  }
  CloudLogger.warning(
    'Skipping Urawa match with missing information',
    logPayload('hiroshima', 'data_extraction', { reason, matchDate }),
  );
}

function logPayload(source: string, stage: string, metadata: Record<string, unknown> = {}) {
  return {
    category: LogCategory.TICKET_COLLECTION,
    context: { stage },
    metadata: { source, ...metadata },
  };
}
