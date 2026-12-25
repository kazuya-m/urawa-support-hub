import type { Page } from 'playwright';
import type { JLeagueDetailPage } from '@/domain/parsers/jleagueDetailPage.ts';
import { CloudLogger } from '@/shared/logging/CloudLogger.ts';
import { LogCategory } from '@/shared/logging/types.ts';
import { getErrorMessage } from '@/shared/utils/errorUtils.ts';
import { openPage, type PageTimeouts, withBrowserPage } from './browserPage.ts';

const CLUB_PAGE_URL = 'https://www.jleague-ticket.jp/club/ur/';
const TIMEOUTS: PageTimeouts = { navigation: 45000, element: 5000 };

const LIST_SELECTORS = {
  rows: [
    '.ticket-tab-child > li:nth-child(2) .game-list > ul > li:not(.game-list-none)',
    '.ticket-tab-child > li:last-child .game-list > ul > li:not(.game-list-none)',
    '.js-ticket-tab-child > li:nth-child(2) .game-list > ul > li:not(.game-list-none)',
  ],
  matchName: [
    '.vs-box-vs-place',
    '.vs-box',
    '.game-title',
    '.match-info',
    '.vs-box-place .team-name',
    '.vs-box-vs-place p',
    '[class*="vs"]',
    '[class*="match"]',
    '.team-vs',
  ],
  matchDate: ['.vs-box-info-day'],
  venue: ['.vs-box-place > span', '.vs-box-vs-place > span'],
  detailLink: ['.vs-box-ticket .ticket-status'],
  saleStatus: ['.vs-box-status .comp-status', '.vs-box-status'],
};

const DETAIL_SELECTORS = {
  title: '.game-info-ttl',
  matchDay: '.game-info-day .day',
  kickoffTime: '.game-info-day .time',
  seatSection: '.list-wrap',
  seatType: '.list-items-cts-desc h5',
  schedule: '.info-schedule-list .item',
  scheduleTitle: '.title',
  scheduleDate: '.date',
};

type ListRow = Record<
  'matchName' | 'matchDate' | 'venue' | 'detailLink' | 'saleStatus',
  string | null
>;

export interface JLeagueListedMatch {
  matchName: string;
  matchDate: string | null;
  venue: string;
  saleStatus: string | null;
  ticketUrl: string;
}

export interface JLeagueScrapedMatch {
  listed: JLeagueListedMatch;
  detailPage: JLeagueDetailPage;
}

export interface JLeagueScrapeResult {
  listedCount: number;
  matches: JLeagueScrapedMatch[];
}

export function scrapeJLeague(
  clubPageUrl = CLUB_PAGE_URL,
  timeouts = TIMEOUTS,
): Promise<JLeagueScrapeResult> {
  return withBrowserPage(timeouts, async (page) => {
    await openPage(page, clubPageUrl, LIST_SELECTORS.rows.join(', '));
    const listedMatches = toListedMatches(await readListRows(page), clubPageUrl);

    const matches: JLeagueScrapedMatch[] = [];
    for (const listed of listedMatches) {
      const detailPage = await readDetailPage(page, listed);
      if (detailPage) matches.push({ listed, detailPage });
    }

    if (listedMatches.length > 0 && matches.length === 0) {
      throw new Error(`All J-League detail pages failed to load (${listedMatches.length} pages)`);
    }
    return { listedCount: listedMatches.length, matches };
  });
}

function readListRows(page: Page): Promise<ListRow[]> {
  return page.evaluate((selectors) => {
    const rows = selectors.rows
      .map((selector) => Array.from(document.querySelectorAll(selector)))
      .find((candidates) => candidates.length > 0) ?? [];

    return rows.map((row) => {
      const firstValue = (candidates: string[], read: (element: Element) => string | null) => {
        for (const selector of candidates) {
          const element = row.querySelector(selector);
          const value = element && read(element);
          if (value) return value;
        }
        return null;
      };
      const text = (element: Element) => (element.textContent ?? '').trim().replace(/\s+/g, ' ');

      return {
        matchName: firstValue(selectors.matchName, text),
        matchDate: firstValue(selectors.matchDate, text),
        venue: firstValue(selectors.venue, text),
        detailLink: firstValue(selectors.detailLink, (element) => element.getAttribute('href')),
        saleStatus: firstValue(selectors.saleStatus, text),
      };
    });
  }, LIST_SELECTORS);
}

function toListedMatches(rows: ListRow[], clubPageUrl: string): JLeagueListedMatch[] {
  const warnings: string[] = [];
  const listedMatches: JLeagueListedMatch[] = [];

  for (const { matchName, matchDate, venue, detailLink, saleStatus } of rows) {
    if (!matchName || !venue || !detailLink) {
      warnings.push(
        `Missing required info: matchName=${matchName}, venue=${venue}, ticketUrl=${detailLink}`,
      );
      continue;
    }
    if (!matchDate) warnings.push(`Match date not found: ${matchName}`);

    const ticketUrl = detailLink.startsWith('/')
      ? `${new URL(clubPageUrl).origin}${detailLink}`
      : detailLink;
    listedMatches.push({ matchName, matchDate, venue, saleStatus, ticketUrl });
  }

  if (warnings.length > 0) {
    CloudLogger.warning('J-League list extraction warnings', {
      category: LogCategory.TICKET_COLLECTION,
      context: { stage: 'data_extraction' },
      metadata: { source: 'jleague', warnings },
    });
  }
  return listedMatches;
}

async function readDetailPage(
  page: Page,
  { matchName, ticketUrl }: JLeagueListedMatch,
): Promise<JLeagueDetailPage | null> {
  try {
    await openPage(page, ticketUrl, DETAIL_SELECTORS.seatSection);
    return await page.evaluate((selectors) => {
      const text = (parent: ParentNode, selector: string) =>
        parent.querySelector(selector)?.textContent ?? null;

      return {
        title: text(document, selectors.title),
        matchDay: text(document, selectors.matchDay),
        kickoffTime: text(document, selectors.kickoffTime),
        seatSections: Array.from(document.querySelectorAll(selectors.seatSection)).map((
          section,
        ) => ({
          seatType: text(section, selectors.seatType) ?? '',
          schedules: Array.from(section.querySelectorAll(selectors.schedule)).map((schedule) => ({
            title: text(schedule, selectors.scheduleTitle) ?? '',
            date: text(schedule, selectors.scheduleDate) ?? '',
          })),
        })),
      };
    }, DETAIL_SELECTORS);
  } catch (error) {
    CloudLogger.warning('Failed to load J-League detail page', {
      category: LogCategory.TICKET_COLLECTION,
      context: { stage: 'detail_page' },
      metadata: { source: 'jleague', matchName, ticketUrl },
      error: { message: getErrorMessage(error) },
    });
    return null;
  }
}
