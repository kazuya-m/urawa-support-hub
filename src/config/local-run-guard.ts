import type { AppConfig } from '@/config/app-config.ts';
import type { LineClient } from '@/infrastructure/clients/LineClient.ts';

const LOCAL_HOSTNAMES = ['127.0.0.1', 'localhost'];

export type JobTarget =
  | { kind: 'cloud_run_job' }
  | { kind: 'local' }
  | { kind: 'refused'; reason: string };

export interface LineChannelConfirmationDeps {
  getBotInfo: LineClient['getBotInfo'];
  confirm: (message: string) => boolean;
  print: (message: string) => void;
}

export function isLocalSupabaseUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'http:' && LOCAL_HOSTNAMES.includes(url.hostname) &&
    url.username === '' && url.password === '';
}

export function checkJobTarget(
  config: Pick<AppConfig, 'runsInCloudRunJob' | 'supabase'>,
  dotenv: Record<string, string>,
): JobTarget {
  if ('CLOUD_RUN_JOB' in dotenv) {
    return { kind: 'refused', reason: 'CLOUD_RUN_JOB is set in .env' };
  }
  if (config.runsInCloudRunJob) return { kind: 'cloud_run_job' };
  if (!config.supabase.url || !isLocalSupabaseUrl(config.supabase.url)) {
    return {
      kind: 'refused',
      reason: 'SUPABASE_URL is not local (http://127.0.0.1 or http://localhost)',
    };
  }
  return { kind: 'local' };
}

export async function confirmLineChannel(
  target: JobTarget,
  deps: LineChannelConfirmationDeps,
): Promise<JobTarget> {
  if (target.kind !== 'local') return target;

  let botInfo: Awaited<ReturnType<LineChannelConfirmationDeps['getBotInfo']>>;
  try {
    botInfo = await deps.getBotInfo();
  } catch (error) {
    return {
      kind: 'refused',
      reason: `Failed to get the LINE channel: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }

  deps.print(
    `送信先の LINE チャネル: ${botInfo.displayName}（${botInfo.basicId}）\n` +
      'このチャネルの友だち全員に送ります',
  );
  if (!deps.confirm('このチャネルはテスト用ですか？')) {
    return { kind: 'refused', reason: 'The LINE channel was not confirmed' };
  }
  return target;
}
