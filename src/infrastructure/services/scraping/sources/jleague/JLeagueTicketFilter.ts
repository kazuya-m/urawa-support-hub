import { J_LEAGUE_SCRAPING_CONFIG } from '@/infrastructure/services/scraping/sources/jleague/JLeagueConfig.ts';

export type JLeagueExclusionReason =
  | 'detail_failed'
  | 'detail_structure_mismatch'
  | 'special_match_name'
  | 'no_away_seat';

export interface JLeagueDetailPageResult {
  listWrapCount: number;
  ticketTypes: string[];
}

const includesKeyword = (text: string, keywords: string[]): boolean =>
  keywords.some((keyword) => text.toLowerCase().includes(keyword.toLowerCase()));

export function findExclusionReason(
  matchName: string,
  detail: JLeagueDetailPageResult | null,
): JLeagueExclusionReason | null {
  if (!detail) return 'detail_failed';
  if (detail.listWrapCount === 0) return 'detail_structure_mismatch';
  if (includesKeyword(matchName, J_LEAGUE_SCRAPING_CONFIG.specialKeywords)) {
    return 'special_match_name';
  }
  const hasAwaySeat = detail.ticketTypes.some((ticketType) =>
    !includesKeyword(ticketType, J_LEAGUE_SCRAPING_CONFIG.specialKeywords) &&
    includesKeyword(ticketType, J_LEAGUE_SCRAPING_CONFIG.awayKeywords)
  );
  return hasAwaySeat ? null : 'no_away_seat';
}

export function countExclusions(
  reasons: (JLeagueExclusionReason | null)[],
): Record<JLeagueExclusionReason, number> {
  const counts: Record<JLeagueExclusionReason, number> = {
    detail_failed: 0,
    detail_structure_mismatch: 0,
    special_match_name: 0,
    no_away_seat: 0,
  };
  for (const reason of reasons) {
    if (reason) counts[reason]++;
  }
  return counts;
}

export function allDetailPagesUnusable(reasons: (JLeagueExclusionReason | null)[]): boolean {
  return reasons.length > 0 &&
    reasons.every((reason) => reason === 'detail_failed' || reason === 'detail_structure_mismatch');
}
