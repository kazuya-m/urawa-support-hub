const LOCAL_HOSTNAMES = ['127.0.0.1', 'localhost'];
const CHANNEL_TOKEN_PATTERN = /^[A-Za-z0-9+/=._-]+$/;
const PORT_PATTERN = /^[1-9][0-9]{0,4}$/;

export const SALE_START_LEAD_MS = 10 * 60 * 1000;

export interface SupabaseTarget {
  url: string;
  serviceRoleKey: string;
}

export type SupabaseTargetResult =
  | { ok: true; target: SupabaseTarget; source: 'shell' | '.env' }
  | { ok: false; reason: string };

export function isLocalSupabaseUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'http:' && LOCAL_HOSTNAMES.includes(url.hostname) &&
    url.username === '' && url.password === '';
}

export function resolveSupabaseTarget(
  shell: Record<string, string | undefined>,
  dotenv: Record<string, string | undefined>,
): SupabaseTargetResult {
  const fromShell = shell.SUPABASE_URL !== undefined ||
    shell.SUPABASE_SERVICE_ROLE_KEY !== undefined;
  const source = fromShell ? shell : dotenv;
  const url = source.SUPABASE_URL;
  const serviceRoleKey = source.SUPABASE_SERVICE_ROLE_KEY;
  const sourceName = fromShell ? 'shell' : '.env';

  if (!url || !serviceRoleKey) {
    return {
      ok: false,
      reason:
        `SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を同じ出どころ（${sourceName}）にそろえて設定してください`,
    };
  }
  if (!isLocalSupabaseUrl(url)) {
    return {
      ok: false,
      reason:
        `SUPABASE_URL（${sourceName}）がローカル（http://127.0.0.1 か http://localhost）ではありません`,
    };
  }
  return { ok: true, target: { url, serviceRoleKey }, source: sourceName };
}

export function buildTestSaleStartDate(now: Date): Date {
  const flooredToMinute = Math.floor(now.getTime() / 60_000) * 60_000;
  return new Date(flooredToMinute + SALE_START_LEAD_MS);
}

export function isWellFormedChannelToken(token: string): boolean {
  return CHANNEL_TOKEN_PATTERN.test(token);
}

export function parsePort(value: string | undefined): number | null {
  if (value === undefined || !PORT_PATTERN.test(value)) return null;
  const port = Number(value);
  return port <= 65535 ? port : null;
}
