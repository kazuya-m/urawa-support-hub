import { load } from '@std/dotenv';
import { type AppConfig, getAppConfig } from '@/config/app-config.ts';
import { checkJobTarget, confirmLineChannel } from '@/config/local-run-guard.ts';
import { getSupabaseAdminClient } from '@/config/supabase.ts';
import { LineClient } from '@/infrastructure/clients/LineClient.ts';
import { TicketRepository } from '@/infrastructure/repositories/TicketRepository.ts';
import { sendSummary, type SendSummaryDeps } from '@/usecases/sendSummary.ts';
import { runJob } from './runJob.ts';

function createSendSummaryDeps(config: AppConfig): SendSummaryDeps {
  return {
    ticketRepository: new TicketRepository(getSupabaseAdminClient()),
    lineClient: new LineClient(config.line),
  };
}

if (import.meta.main) {
  const dotenv = await load({ export: true }).catch(() => ({}));
  const config = getAppConfig();
  const target = await confirmLineChannel(checkJobTarget(config, dotenv), {
    getBotInfo: () => new LineClient(config.line).getBotInfo(),
    confirm,
    print: console.log,
  });
  Deno.exit(
    await runJob(
      { name: 'send-summary', target, ...config.cloudRunJob },
      () => sendSummary(createSendSummaryDeps(config)),
    ),
  );
}
