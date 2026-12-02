import { TicketCollectionService } from '@/infrastructure/services/scraping/TicketCollectionService.ts';
import { JLeagueScrapingService } from '@/infrastructure/services/scraping/sources/jleague/JLeagueScrapingService.ts';
import { HiroshimaScrapingService } from '@/infrastructure/services/scraping/sources/hiroshima/HiroshimaScrapingService.ts';
import { PlaywrightClient } from '@/infrastructure/clients/PlaywrightClient.ts';
import { BrowserManager } from '@/infrastructure/services/scraping/shared/BrowserManager.ts';
import type { Ticket } from '@/domain/entities/Ticket.ts';
import { formatJST } from '@/shared/utils/datetime.ts';

function toJson(ticket: Ticket) {
  return {
    id: ticket.id,
    matchName: ticket.matchName,
    matchDate: ticket.matchDate.toISOString(),
    homeTeam: ticket.homeTeam,
    awayTeam: ticket.awayTeam,
    saleStartDate: ticket.saleStartDate?.toISOString() ?? null,
    saleEndDate: ticket.saleEndDate?.toISOString() ?? null,
    venue: ticket.venue,
    ticketTypes: ticket.ticketTypes,
    ticketUrl: ticket.ticketUrl,
    saleStatus: ticket.saleStatus,
    createdAt: ticket.createdAt?.toISOString() ?? null,
    updatedAt: ticket.updatedAt?.toISOString() ?? null,
    scrapedAt: ticket.scrapedAt.toISOString(),
  };
}

function printTicket(ticket: Ticket, index: number): void {
  console.log(`\n【試合 ${index + 1}】`);
  console.log(`  対戦: ${ticket.matchName}`);
  console.log(`  試合日時: ${formatJST(ticket.matchDate, 'yyyy/MM/dd')}`);
  console.log(`  会場: ${ticket.venue ?? '未定'}`);
  console.log(`  販売開始: ${ticket.saleStartDate ? formatJST(ticket.saleStartDate) : '未定'}`);
  console.log(`  購入URL: ${ticket.ticketUrl ?? '-'}`);
}

async function main(): Promise<number> {
  if (Deno.env.get('ENABLE_LIVE_SCRAPING') !== 'true') {
    console.warn(
      '実サイトへのスクレイピングは無効です。deno task demo:scraping で実行してください',
    );
    return 1;
  }
  console.log('実サイトにアクセスします。頻繁な実行は避けてください');

  // スクレイピングサービス間でブラウザを共有すると並行実行で競合するため、サイトごとに分ける
  const collectionService = new TicketCollectionService([
    new JLeagueScrapingService(new BrowserManager(new PlaywrightClient())),
    new HiroshimaScrapingService(new BrowserManager(new PlaywrightClient())),
  ]);

  try {
    const startTime = Date.now();
    const tickets = await collectionService.collectAllTickets();
    console.log(`\n取得: ${tickets.length} 件（${Date.now() - startTime}ms）`);
    tickets.forEach(printTicket);

    const outputPath = await Deno.makeTempFile({
      prefix: 'scraping-test-result-',
      suffix: '.json',
    });
    await Deno.writeTextFile(
      outputPath,
      JSON.stringify(
        {
          timestamp: new Date().toISOString(),
          ticketCount: tickets.length,
          tickets: tickets.map(toJson),
        },
        null,
        2,
      ),
    );
    console.log(`\nJSON: ${outputPath}`);
    return 0;
  } catch (error) {
    console.error('\nスクレイピングに失敗しました');
    console.error(error);
    return 1;
  }
}

if (import.meta.main) {
  Deno.exit(await main());
}
