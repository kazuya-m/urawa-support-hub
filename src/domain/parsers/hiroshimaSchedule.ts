import { includesAnyKeyword } from './keywordMatching.ts';

export interface HiroshimaScheduleRow {
  matchInfoHtml: string | null;
  opponent: string | null;
  generalSaleCell: { text: string; rowspan: number } | null;
  saleStatus: string | null;
}

export interface HiroshimaUrawaMatch {
  matchDate: string;
  matchTime?: string;
  opponent: string;
  venue: string;
  saleStatus: string;
  saleDate?: string;
  ticketUrl: string;
  ticketTypes: string[];
}

export interface HiroshimaSkippedMatch {
  reason: 'kickoff_undecided' | 'match_date_missing' | 'sale_status_missing';
  matchDate?: string;
}

const URAWA_KEYWORDS = ['浦和', 'urawa', 'reds'];

// 日程表には会場の記載がない
export const HIROSHIMA_HOME_STADIUM = 'エディオンピースウイング広島';
const TICKET_PURCHASE_URL = 'https://ticket.sanfrecce.co.jp/';
const VISITOR_SEAT_TYPES = ['ビジター席'];

export function listUrawaMatches(
  rows: HiroshimaScheduleRow[],
): { matches: HiroshimaUrawaMatch[]; skipped: HiroshimaSkippedMatch[] } {
  const matches: HiroshimaUrawaMatch[] = [];
  const skipped: HiroshimaSkippedMatch[] = [];

  for (const { row, saleDate } of resolveSharedSaleDates(rows)) {
    const opponent = row.opponent?.trim();
    if (!opponent || !includesAnyKeyword(opponent, URAWA_KEYWORDS)) continue;

    const { matchDate, matchTime, venue, isKickoffUndecided } = parseMatchInfo(row.matchInfoHtml);
    const saleStatus = row.saleStatus?.trim();

    if (isKickoffUndecided) {
      skipped.push({ reason: 'kickoff_undecided', matchDate });
    } else if (!matchDate) {
      skipped.push({ reason: 'match_date_missing' });
    } else if (!saleStatus) {
      skipped.push({ reason: 'sale_status_missing', matchDate });
    } else {
      matches.push({
        matchDate,
        matchTime,
        opponent,
        venue: venue ?? HIROSHIMA_HOME_STADIUM,
        saleStatus,
        saleDate,
        ticketUrl: TICKET_PURCHASE_URL,
        ticketTypes: VISITOR_SEAT_TYPES,
      });
    }
  }

  return { matches, skipped };
}

function resolveSharedSaleDates(
  rows: HiroshimaScheduleRow[],
): { row: HiroshimaScheduleRow; saleDate?: string }[] {
  let shared: { saleDate?: string; remainingRows: number } = { remainingRows: 0 };

  return rows.map((row) => {
    if (row.generalSaleCell) {
      const { text, rowspan } = row.generalSaleCell;
      shared = { saleDate: text.trim() || undefined, remainingRows: rowspan };
    }
    if (shared.remainingRows === 0) return { row };
    shared = { ...shared, remainingRows: shared.remainingRows - 1 };
    return { row, saleDate: shared.saleDate };
  });
}

function parseMatchInfo(html: string | null): {
  matchDate?: string;
  matchTime?: string;
  venue?: string;
  isKickoffUndecided: boolean;
} {
  const lines = (html ?? '')
    .split(/<br\s*\/?>/i)
    .map((line) => line.replace(/<[^>]*>/g, '').trim())
    .filter((line) => line);

  let matchDate: string | undefined;
  let matchTime: string | undefined;
  let venue: string | undefined;
  let isKickoffUndecided = false;

  for (const line of lines) {
    const dateMatch = line.match(/(\d{1,2}\.\d{1,2})\s*\[[^\]]+\]/);
    const timeMatch = line.match(/(\d{1,2}:\d{2})\s*K\.O\./);
    if (dateMatch) {
      matchDate = dateMatch[1];
    } else if (timeMatch) {
      matchTime = timeMatch[1];
    } else if (line.includes('キックオフ時刻未定')) {
      isKickoffUndecided = true;
    } else if (line.includes('エディオン') || line.includes('広島')) {
      venue = line;
    }
  }

  return { matchDate, matchTime, venue, isKickoffUndecided };
}
