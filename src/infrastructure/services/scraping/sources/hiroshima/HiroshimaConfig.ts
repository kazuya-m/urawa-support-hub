/**
 * サンフレッチェ広島公式サイト スクレイピング設定
 */
export interface HiroshimaSchedulePageConfig {
  selectors: {
    ticketContainer: string[];
    matchInfo: string;
    opponent: string[];
    generalSale: string;
    ticketStatus: string[];
  };
}

/**
 * サンフレッチェ広島統合設定
 */
export interface HiroshimaScrapingConfig {
  baseUrl: string;
  schedulePageConfig: HiroshimaSchedulePageConfig;
  saleStatusKeywords: {
    soldOut: string[];
    ended: string[];
    onSale: string[];
    beforeSale: string[];
  };
  timeouts: {
    pageLoad: number;
    elementWait: number;
  };
  retry: {
    maxRetries: number;
    baseDelay: number;
  };
}

export const HIROSHIMA_SCRAPING_CONFIG: HiroshimaScrapingConfig = {
  baseUrl: 'https://www.sanfrecce.co.jp/tickets/schedule',

  schedulePageConfig: {
    selectors: {
      // チケット情報を含む試合行
      ticketContainer: [
        'tr.cmn--btr',
        'table tbody tr',
      ],
      // 試合日・キックオフ時刻（<br> 区切り）
      matchInfo: 'td:first-child p',
      // 対戦相手（2番目のtdのimg alt属性）
      opponent: [
        'td:nth-child(2) img',
        'td:nth-child(2) .match--item--vsteam img',
      ],
      // 一般販売の販売日。4〜6 列目は会員向けの先行販売日
      generalSale: 'td:nth-child(7)',
      // チケット販売状況（最後の td：販売開始前・WEBで購入・販売終了・全席種完売）
      // 販売日の列を rowspan で共有する後続行は td が 4 つしかなく、販売中は <a>WEBで購入</a> になる
      ticketStatus: [
        'td:nth-child(8) span',
        'td:last-child span',
        'td:nth-child(8)',
        'td:last-child',
      ],
    },
  },

  // 販売状況キーワード（「チケット購入」列の表示。2026-11-10 にサイトで確認）
  saleStatusKeywords: {
    // 「販売終了」の代わりに表示される（確認時点ではページ内の HTML コメントにのみ存在）
    soldOut: ['全席種完売'],
    ended: ['販売終了'],
    // 販売中は購入ボタン（ticket.sanfrecce.co.jp へのリンク）の文言
    onSale: ['WEBで購入'],
    beforeSale: ['販売開始前'],
  },

  timeouts: {
    pageLoad: 30000,
    elementWait: 10000,
  },

  retry: {
    maxRetries: 2,
    baseDelay: 2000,
  },
};
