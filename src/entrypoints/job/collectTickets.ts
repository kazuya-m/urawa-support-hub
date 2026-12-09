import { load } from '@std/dotenv';
import { type AppConfig, getAppConfig } from '@/config/app-config.ts';
import { checkJobTarget } from '@/config/local-run-guard.ts';
import { getSupabaseAdminClient } from '@/config/supabase.ts';
import { PlaywrightClient } from '@/infrastructure/clients/PlaywrightClient.ts';
import { CloudTasksClient } from '@/infrastructure/clients/CloudTasksClient.ts';
import { TicketRepository } from '@/infrastructure/repositories/TicketRepository.ts';
import { NotificationSchedulerService } from '@/infrastructure/services/notification/NotificationSchedulerService.ts';
import { TicketCollectionService } from '@/infrastructure/services/scraping/TicketCollectionService.ts';
import { BrowserManager } from '@/infrastructure/services/scraping/shared/BrowserManager.ts';
import { JLeagueScrapingService } from '@/infrastructure/services/scraping/sources/jleague/JLeagueScrapingService.ts';
import { HiroshimaScrapingService } from '@/infrastructure/services/scraping/sources/hiroshima/HiroshimaScrapingService.ts';
import { collectTickets, type CollectTicketsDeps } from '@/usecases/collectTickets.ts';
import { runJob } from './runJob.ts';

function createCollectTicketsDeps(config: AppConfig): CollectTicketsDeps {
  const supabaseClient = getSupabaseAdminClient();

  // スクレイピングサービス間でブラウザを共有すると並行実行で競合するため、サイトごとに分ける
  const scrapingServices = [
    new JLeagueScrapingService(new BrowserManager(new PlaywrightClient())),
    new HiroshimaScrapingService(new BrowserManager(new PlaywrightClient())),
  ];

  return {
    ticketCollectionService: new TicketCollectionService(scrapingServices),
    ticketRepository: new TicketRepository(supabaseClient),
    notificationSchedulerService: config.cloudTasks
      ? new NotificationSchedulerService(
        new CloudTasksClient(config.cloudTasks),
        config.notificationUrl,
      )
      : null,
    now: () => new Date(),
  };
}

if (import.meta.main) {
  const dotenv = await load({ export: true }).catch(() => ({}));
  const config = getAppConfig();
  Deno.exit(
    await runJob(
      { name: 'collect-tickets', target: checkJobTarget(config, dotenv), ...config.cloudRunJob },
      () => collectTickets(createCollectTicketsDeps(config)),
    ),
  );
}
