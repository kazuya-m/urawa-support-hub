import { load } from '@std/dotenv';
import { type AppConfig, getAppConfig } from '@/config/app-config.ts';
import { checkJobTarget } from '@/config/local-run-guard.ts';
import { getSupabaseAdminClient } from '@/config/supabase.ts';
import { CloudTasksClient } from '@/infrastructure/clients/CloudTasksClient.ts';
import { TicketRepository } from '@/infrastructure/repositories/TicketRepository.ts';
import { NotificationSchedulerService } from '@/infrastructure/services/notification/NotificationSchedulerService.ts';
import { HiroshimaDataParser } from '@/infrastructure/services/scraping/sources/hiroshima/parser/HiroshimaDataParser.ts';
import { JLeagueDataParser } from '@/infrastructure/services/scraping/sources/jleague/parser/JLeagueDataParser.ts';
import { scrapeHiroshima } from '@/infra/scrapers/scrapeHiroshima.ts';
import { scrapeJLeague } from '@/infra/scrapers/scrapeJLeague.ts';
import { collectHiroshimaTickets, collectJLeagueTickets } from '@/usecases/collectSiteTickets.ts';
import { collectTickets, type CollectTicketsDeps } from '@/usecases/collectTickets.ts';
import { runJob } from './runJob.ts';

function createCollectTicketsDeps(config: AppConfig): CollectTicketsDeps {
  const supabaseClient = getSupabaseAdminClient();

  const now = () => new Date();

  return {
    sites: [
      {
        serviceName: 'J-League',
        collectTickets: () =>
          collectJLeagueTickets({ scrape: scrapeJLeague, parser: new JLeagueDataParser(), now }),
      },
      {
        serviceName: 'Hiroshima',
        collectTickets: () =>
          collectHiroshimaTickets({ scrape: scrapeHiroshima, parser: new HiroshimaDataParser() }),
      },
    ],
    ticketRepository: new TicketRepository(supabaseClient),
    notificationSchedulerService: config.cloudTasks
      ? new NotificationSchedulerService(
        new CloudTasksClient(config.cloudTasks),
        config.notificationUrl,
      )
      : null,
    now,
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
