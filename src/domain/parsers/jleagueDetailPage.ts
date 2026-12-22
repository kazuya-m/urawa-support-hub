import { includesAnyKeyword } from './keywordMatching.ts';

export interface JLeagueSaleSchedule {
  title: string;
  date: string;
}

export interface JLeagueSeatSection {
  seatType: string;
  schedules: JLeagueSaleSchedule[];
}

export interface JLeagueDetailPage {
  title: string | null;
  matchDay: string | null;
  kickoffTime: string | null;
  seatSections: JLeagueSeatSection[];
}

export type JLeaguePageVerdict = 'away' | 'excluded' | 'no_away_seats';

export interface JLeagueMatchDetail {
  verdict: JLeaguePageVerdict;
  matchName: string;
  competition?: string;
  matchDateTime?: string;
  awaySeatTypes: string[];
  generalSaleDate?: string;
}

const AWAY_KEYWORDS = ['アウェイ', 'ビジター', 'ミックス', 'away', 'visitor', 'mix'];

const EXCLUDED_KEYWORDS = [
  '駐車',
  'parking',
  '企画チケット',
  '企画席',
  '車椅子',
  '車いす',
  '障がい者',
  '障害者',
  '招待',
  'VIP',
  'プレミアム',
  'premium',
  'ピッチサイド',
  'pitchside',
  'スイート',
  'suite',
  'バックステージ',
];

const GENERAL_SALE_TITLES = ['一般発売', '一般販売'];

const TITLE_SEPARATOR = '\u3000';

const isAwaySeat = (seatType: string) => includesAnyKeyword(seatType, AWAY_KEYWORDS);
const isExcluded = (text: string) => includesAnyKeyword(text, EXCLUDED_KEYWORDS);

export function interpretJLeagueDetailPage(
  page: JLeagueDetailPage,
  listedMatchName: string,
): JLeagueMatchDetail {
  const [titleMatchName, competition] = splitTitle(page.title);
  const matchName = titleMatchName ?? listedMatchName;
  const seatSections = page.seatSections
    .map((section) => ({ ...section, seatType: section.seatType.trim() }))
    .filter((section) => section.seatType);
  const awaySections = seatSections.filter((section) => isAwaySeat(section.seatType));

  return {
    verdict: judgePage(matchName, page.title, seatSections.map((section) => section.seatType)),
    matchName,
    competition,
    matchDateTime: joinMatchDateTime(page),
    awaySeatTypes: awaySections.map((section) => section.seatType),
    generalSaleDate: findGeneralSaleDate(awaySections),
  };
}

function splitTitle(title: string | null): [string | undefined, string | undefined] {
  const [matchName, competition] = (title ?? '').trim().split(TITLE_SEPARATOR);
  return [matchName?.trim() || undefined, competition?.trim() || undefined];
}

function joinMatchDateTime(page: JLeagueDetailPage): string | undefined {
  const day = page.matchDay?.trim();
  const time = page.kickoffTime?.trim();
  return day && time ? `${day} ${time}` : undefined;
}

function findGeneralSaleDate(sections: JLeagueSeatSection[]): string | undefined {
  return sections
    .flatMap((section) => section.schedules)
    .filter(({ title }) => GENERAL_SALE_TITLES.some((keyword) => title.includes(keyword)))
    .map(({ date }) => date.trim())
    .find((date) => date);
}

function judgePage(
  matchName: string,
  title: string | null,
  seatTypes: string[],
): JLeaguePageVerdict {
  if (isExcluded(matchName)) return 'excluded';

  const awaySeatTypes = seatTypes.filter(isAwaySeat);
  if (awaySeatTypes.some((seatType) => !isExcluded(seatType))) return 'away';

  const isExpectedExclusion = awaySeatTypes.length > 0 ||
    isExcluded(title ?? '') ||
    (seatTypes.length > 0 && seatTypes.every(isExcluded));
  return isExpectedExclusion ? 'excluded' : 'no_away_seats';
}
