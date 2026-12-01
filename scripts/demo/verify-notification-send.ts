import { load } from '@std/dotenv';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  isValidNotificationType,
  NOTIFICATION_TYPES,
  type NotificationType,
} from '@/domain/config/NotificationConfig.ts';
import { calculateNotificationTime, isWithinSendWindow } from '@/domain/notification.ts';
import { Ticket } from '@/domain/entities/Ticket.ts';
import { TicketRepository } from '@/infrastructure/repositories/TicketRepository.ts';
import { LineClient, type LineMessage } from '@/infrastructure/clients/LineClient.ts';
import { formatJST } from '@/shared/utils/datetime.ts';
import {
  buildTestSaleStartDate,
  isWellFormedChannelToken,
  parsePort,
  resolveSupabaseTarget,
  type SupabaseTarget,
} from './notificationSendCheck.ts';

const TEST_MATCH_NAME_PREFIX = '【送信テスト】';
const DEFAULT_PORT = 8090;
const SERVICE_NET_ALLOWLIST = '0.0.0.0,127.0.0.1,localhost,api.line.me';
const HEALTH_TIMEOUT_MS = 180_000;
const REQUEST_TIMEOUT_MS = 60_000;
const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
const STOP_SIGNALS: Deno.Signal[] = ['SIGINT', 'SIGTERM', 'SIGHUP'];

const USAGE = `使い方:
  deno task demo:verify-send [--type day_before|hour_before|minutes_before] [--port <番号>]
  deno task demo:verify-send cleanup
  deno task demo:verify-send --help

オプション:
  --type  通知タイプ（既定 ${NOTIFICATION_TYPES.HOUR_BEFORE}）
  --port  サービスの待ち受けポート（既定 ${DEFAULT_PORT}）

cleanup は、試合名が ${TEST_MATCH_NAME_PREFIX} で始まるテスト用チケットを削除する

必要な環境変数:
  LINE_TEST_CHANNEL_ACCESS_TOKEN  LINE のテスト用チャネルのトークン（シェルの環境変数だけから読む）
  SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY  ローカルの Supabase（シェル、なければ .env）`;

interface Options {
  command: 'run' | 'cleanup' | 'help';
  notificationType: NotificationType;
  port: number;
}

interface NotificationRowView {
  id: string;
  notification_type: string;
  notification_time: string;
  status: string;
  sent_at: string | null;
  claimed_at: string | null;
  message: LineMessage | null;
}

interface Check {
  label: string;
  ok: boolean;
  detail?: string;
}

interface SendResponse {
  status: number;
  body: { outcome?: { kind?: string; reason?: string } } & Record<string, unknown>;
}

function parseOptions(args: string[]): Options | string {
  const options: Options = {
    command: 'run',
    notificationType: NOTIFICATION_TYPES.HOUR_BEFORE,
    port: DEFAULT_PORT,
  };
  if (args.includes('--help')) return { ...options, command: 'help' };
  if (args[0] === 'cleanup') {
    return args.length === 1
      ? { ...options, command: 'cleanup' }
      : 'cleanup には引数を付けられません';
  }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--type') {
      const value = args[++i];
      if (!isValidNotificationType(value)) return `--type が不正です: ${value ?? '（値なし）'}`;
      options.notificationType = value;
    } else if (arg === '--port') {
      const port = parsePort(args[++i]);
      if (port === null) return `--port が不正です: ${args[i] ?? '（値なし）'}`;
      options.port = port;
    } else {
      return `不明な引数です: ${arg}`;
    }
  }
  return options;
}

function createLocalClient(target: SupabaseTarget): SupabaseClient {
  return createClient(target.url, target.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function deleteTestTickets(client: SupabaseClient): Promise<number> {
  const { data, error } = await client
    .from('tickets')
    .delete()
    .like('match_name', `${TEST_MATCH_NAME_PREFIX}%`)
    .select('id');
  if (error) throw new Error(`テスト用チケットの削除に失敗しました: ${error.message}`);
  return data?.length ?? 0;
}

async function deleteTicket(client: SupabaseClient, ticketId: string): Promise<void> {
  const { error } = await client.from('tickets').delete().eq('id', ticketId);
  if (error) throw new Error(`テスト用チケットの削除に失敗しました: ${error.message}`);
}

async function fetchBotInfo(
  token: string,
): Promise<{ displayName: string; basicId: string } | string> {
  try {
    const response = await fetch('https://api.line.me/v2/bot/info', {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return `LINE のチャネル情報を取得できませんでした（HTTP ${response.status}）`;
    }
    const body = await response.json();
    return { displayName: String(body.displayName), basicId: String(body.basicId) };
  } catch (error) {
    return `LINE のチャネル情報を取得できませんでした: ${
      error instanceof Error ? error.name : 'unknown'
    }`;
  }
}

async function respondsOnHealth(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`, {
      signal: AbortSignal.timeout(2_000),
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

async function respondsOnPort(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/`, {
      signal: AbortSignal.timeout(2_000),
    });
    await response.body?.cancel();
    return true;
  } catch {
    return false;
  }
}

function killQuietly(child: Deno.ChildProcess): void {
  try {
    child.kill('SIGTERM');
  } catch {
    return;
  }
}

function startService(
  target: SupabaseTarget,
  lineToken: string,
  port: number,
): Deno.ChildProcess {
  return new Deno.Command('deno', {
    args: [
      'run',
      '--no-prompt',
      `--allow-net=${SERVICE_NET_ALLOWLIST}`,
      '--allow-env',
      '--allow-read',
      '--allow-sys=osRelease',
      'src/entrypoints/service/main.ts',
    ],
    cwd: REPO_ROOT,
    env: {
      SUPABASE_URL: target.url,
      SUPABASE_SERVICE_ROLE_KEY: target.serviceRoleKey,
      LINE_CHANNEL_ACCESS_TOKEN: lineToken,
      PORT: String(port),
      NODE_ENV: 'development',
    },
    stdin: 'null',
    stdout: 'inherit',
    stderr: 'inherit',
  }).spawn();
}

async function waitForHealth(
  child: Deno.ChildProcess,
  port: number,
  signal: AbortSignal,
): Promise<void> {
  let exited = false;
  child.status.then(() => exited = true, () => exited = true);
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    if (exited) throw new Error('サービスが起動中に終了しました');
    if (await respondsOnHealth(port)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('サービスの起動を待ちきれませんでした');
}

async function postSendNotification(
  port: number,
  payload: Record<string, string>,
): Promise<SendResponse> {
  const response = await fetch(`http://127.0.0.1:${port}/api/send-notification`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await response.text();
  let body: SendResponse['body'] = {};
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text };
  }
  return { status: response.status, body };
}

async function fetchNotificationRows(
  client: SupabaseClient,
  ticketId: string,
): Promise<NotificationRowView[]> {
  const { data, error } = await client
    .from('notifications')
    .select('id, notification_type, notification_time, status, sent_at, claimed_at, message')
    .eq('ticket_id', ticketId);
  if (error) throw new Error(`notifications の取得に失敗しました: ${error.message}`);
  return data ?? [];
}

function describe(response: SendResponse): string {
  return `HTTP ${response.status} ${JSON.stringify(response.body.outcome ?? response.body)}`;
}

function sameInstant(a: string | null, b: string | null): boolean {
  return a !== null && b !== null && new Date(a).getTime() === new Date(b).getTime();
}

async function runVerification(
  options: Options,
  target: SupabaseTarget,
  client: SupabaseClient,
  lineToken: string,
  registerCleanup: (task: () => Promise<void>) => void,
  signal: AbortSignal,
): Promise<Check[]> {
  if (await respondsOnPort(options.port)) {
    throw new Error(`ポート ${options.port} で既に何かが応答しています。--port で変えてください`);
  }

  console.log(`サービスをポート ${options.port} で起動します`);
  const child = startService(target, lineToken, options.port);
  registerCleanup(async () => {
    killQuietly(child);
    await child.status;
  });
  await waitForHealth(child, options.port, signal);
  signal.throwIfAborted();

  const now = new Date();
  const saleStartDate = buildTestSaleStartDate(now);
  if (!isWithinSendWindow(options.notificationType, saleStartDate, now)) {
    throw new Error(
      '計算した販売日時では送信の許容範囲に入りません。NOTIFICATION_TIMING_CONFIG を確認してください',
    );
  }
  const notificationTime = calculateNotificationTime(options.notificationType, saleStartDate);

  const ticket = await Ticket.createNew({
    matchName: `${TEST_MATCH_NAME_PREFIX}浦和レッズ vs テスト ${now.toISOString()}`,
    matchDate: new Date(saleStartDate.getTime() + 7 * 24 * 60 * 60 * 1000),
    homeTeam: '浦和レッズ',
    awayTeam: 'テスト',
    competition: null,
    venue: 'テスト会場',
    saleStartDate,
    saleEndDate: null,
    ticketTypes: null,
    ticketUrl: null,
    saleStatus: 'before_sale',
    scrapedAt: now,
  });
  signal.throwIfAborted();
  registerCleanup(() => deleteTicket(client, ticket.id));
  await new TicketRepository(client).upsert(ticket);
  signal.throwIfAborted();
  console.log(
    `テスト用チケット ${ticket.id} を作成しました（販売開始 ${
      formatJST(saleStartDate, 'yyyy/MM/dd HH:mm')
    } JST、送信時刻 ${formatJST(notificationTime, 'yyyy/MM/dd HH:mm')} JST）`,
  );

  const payload = {
    ticketId: ticket.id,
    notificationType: options.notificationType,
    notificationTime: notificationTime.toISOString(),
  };
  const checks: Check[] = [];

  signal.throwIfAborted();
  const first = await postSendNotification(options.port, payload);
  checks.push({
    label: '1 回目: 200 で outcome が sent',
    ok: first.status === 200 && first.body.outcome?.kind === 'sent',
    detail: describe(first),
  });

  const rowsAfterFirst = await fetchNotificationRows(client, ticket.id);
  const row = rowsAfterFirst[0];
  checks.push({
    label: '1 回目の後: notifications の行が 1 件',
    ok: rowsAfterFirst.length === 1,
    detail: `${rowsAfterFirst.length} 件`,
  });
  checks.push({
    label: '1 回目の後: 行のキー（通知タイプ・送信時刻）が一致',
    ok: row !== undefined && row.notification_type === options.notificationType &&
      new Date(row.notification_time).getTime() === notificationTime.getTime(),
    detail: row ? `${row.notification_type} ${row.notification_time}` : '行なし',
  });
  checks.push({
    label: '1 回目の後: status が sent で sent_at・claimed_at・message がある',
    ok: row !== undefined && row.status === 'sent' && row.sent_at !== null &&
      row.claimed_at !== null && row.message !== null,
    detail: row ? `status=${row.status} id(X-Line-Retry-Key)=${row.id}` : '行なし',
  });

  signal.throwIfAborted();
  const second = await postSendNotification(options.port, payload);
  checks.push({
    label: '2 回目: 200 で outcome が skipped / already_sent',
    ok: second.status === 200 && second.body.outcome?.kind === 'skipped' &&
      second.body.outcome?.reason === 'already_sent',
    detail: describe(second),
  });

  const rowsAfterSecond = await fetchNotificationRows(client, ticket.id);
  const rowAfterSecond = rowsAfterSecond[0];
  checks.push({
    label: '2 回目の後: 行が 1 件のままで id・sent_at・claimed_at が変わらない',
    ok: rowsAfterSecond.length === 1 && row !== undefined && rowAfterSecond !== undefined &&
      rowAfterSecond.id === row.id && rowAfterSecond.status === 'sent' &&
      sameInstant(rowAfterSecond.sent_at, row.sent_at) &&
      sameInstant(rowAfterSecond.claimed_at, row.claimed_at),
    detail: `${rowsAfterSecond.length} 件`,
  });

  signal.throwIfAborted();
  if (first.body.outcome?.kind === 'sent' && row?.message) {
    const result = await new LineClient({ channelAccessToken: lineToken })
      .broadcastWithRetryKey(row.message, row.id);
    checks.push({
      label: '同じ X-Line-Retry-Key で直接送ると LINE が 409（受理済み）を返す',
      ok: result.kind === 'already_accepted',
      detail: result.kind === 'accepted'
        ? 'accepted（テスト用チャネルに 2 通目が届いたはず）'
        : JSON.stringify(result),
    });
  }

  return checks;
}

async function main(): Promise<number> {
  const options = parseOptions(Deno.args);
  if (typeof options === 'string') {
    console.error(`${options}\n\n${USAGE}`);
    return 1;
  }
  if (options.command === 'help') {
    console.log(USAGE);
    return 0;
  }

  const dotenv = await load({ export: false }).catch(() => ({} as Record<string, string>));
  const resolved = resolveSupabaseTarget({
    SUPABASE_URL: Deno.env.get('SUPABASE_URL'),
    SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  }, dotenv);
  if (!resolved.ok) {
    console.error(`${resolved.reason}。何もせずに終了します`);
    return 1;
  }
  const { target } = resolved;
  console.log(`接続先の Supabase: ${target.url}（${resolved.source}）`);
  const client = createLocalClient(target);

  if (options.command === 'cleanup') {
    const deleted = await deleteTestTickets(client);
    console.log(`テスト用チケットを ${deleted} 件削除しました`);
    return 0;
  }

  const lineToken = Deno.env.get('LINE_TEST_CHANNEL_ACCESS_TOKEN');
  if (!lineToken) {
    console.error(
      `LINE_TEST_CHANNEL_ACCESS_TOKEN が設定されていません。何もせずに終了します\n\n${USAGE}`,
    );
    return 1;
  }
  if (!isWellFormedChannelToken(lineToken)) {
    console.error(
      'LINE_TEST_CHANNEL_ACCESS_TOKEN に使えない文字（空白・改行など）が含まれています。何もせずに終了します',
    );
    return 1;
  }
  if (
    lineToken === Deno.env.get('LINE_CHANNEL_ACCESS_TOKEN') ||
    lineToken === dotenv.LINE_CHANNEL_ACCESS_TOKEN
  ) {
    console.error(
      'LINE_TEST_CHANNEL_ACCESS_TOKEN が LINE_CHANNEL_ACCESS_TOKEN と同じです。テスト用チャネルのトークンを渡してください',
    );
    return 1;
  }

  const botInfo = await fetchBotInfo(lineToken);
  if (typeof botInfo === 'string') {
    console.error(botInfo);
    return 1;
  }
  console.log(
    `送信先の LINE チャネル: ${botInfo.displayName}（${botInfo.basicId}）\n` +
      `通知タイプ: ${options.notificationType}。このチャネルの友だち全員に 1 通送ります`,
  );
  if (!confirm('このチャネルはテスト用ですか？')) {
    console.log('中止しました');
    return 1;
  }

  const cleanupTasks: (() => Promise<void>)[] = [];
  const abort = new AbortController();
  const onStop = () => {
    console.error('中断します。後片付けをしています');
    abort.abort();
  };
  for (const stopSignal of STOP_SIGNALS) Deno.addSignalListener(stopSignal, onStop);

  try {
    const checks = await runVerification(
      options,
      target,
      client,
      lineToken,
      (task) => cleanupTasks.push(task),
      abort.signal,
    );
    console.log('\n結果:');
    for (const check of checks) {
      console.log(
        `  ${check.ok ? 'OK' : 'NG'}  ${check.label}${check.detail ? `（${check.detail}）` : ''}`,
      );
    }
    console.log('\nLINE のテスト用チャネルに通知が 1 通だけ届いたことを目で確かめてください');
    return checks.every((check) => check.ok) ? 0 : 1;
  } catch (error) {
    console.error(abort.signal.aborted ? '中断しました' : errorMessage(error));
    return abort.signal.aborted ? 130 : 1;
  } finally {
    let failures = 0;
    for (const task of cleanupTasks.reverse()) {
      try {
        await task();
      } catch (error) {
        failures++;
        console.error(errorMessage(error));
      }
    }
    for (const stopSignal of STOP_SIGNALS) Deno.removeSignalListener(stopSignal, onStop);
    console.log(
      failures === 0
        ? '後片付けが終わりました'
        : `後片付けに ${failures} 件失敗しました。deno task demo:verify-send cleanup を実行してください`,
    );
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

if (import.meta.main) {
  try {
    Deno.exit(await main());
  } catch (error) {
    console.error(errorMessage(error));
    Deno.exit(1);
  }
}
