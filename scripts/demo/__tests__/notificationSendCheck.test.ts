import { assert, assertEquals } from 'std/assert/mod.ts';
import { NOTIFICATION_TYPE_VALUES } from '@/domain/config/NotificationConfig.ts';
import { isWithinSendWindow } from '@/domain/notification.ts';
import {
  buildTestSaleStartDate,
  isLocalSupabaseUrl,
  isWellFormedChannelToken,
  parsePort,
  resolveSupabaseTarget,
} from '../notificationSendCheck.ts';

Deno.test('isLocalSupabaseUrl accepts only http on 127.0.0.1 or localhost', () => {
  assert(isLocalSupabaseUrl('http://127.0.0.1:54321'));
  assert(isLocalSupabaseUrl('http://localhost:54321'));
  assert(isLocalSupabaseUrl('http://localhost:54321/'));

  assert(!isLocalSupabaseUrl('https://example.supabase.co'));
  assert(!isLocalSupabaseUrl('https://localhost:54321'));
  assert(!isLocalSupabaseUrl('http://localhost.example.com:54321'));
  assert(!isLocalSupabaseUrl('http://127.0.0.1.example.com'));
  assert(!isLocalSupabaseUrl('http://127.0.0.1@example.com'));
  assert(!isLocalSupabaseUrl('http://user:pass@localhost:54321'));
  assert(!isLocalSupabaseUrl('http://host.docker.internal:54321'));
  assert(!isLocalSupabaseUrl('http://[::1]:54321'));
  assert(!isLocalSupabaseUrl('127.0.0.1:54321'));
  assert(!isLocalSupabaseUrl(''));
});

Deno.test('resolveSupabaseTarget prefers the shell and never mixes sources', () => {
  const local = { SUPABASE_URL: 'http://127.0.0.1:54321', SUPABASE_SERVICE_ROLE_KEY: 'local-key' };
  const remote = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'remote-key',
  };

  assertEquals(resolveSupabaseTarget(local, remote), {
    ok: true,
    target: { url: local.SUPABASE_URL, serviceRoleKey: 'local-key' },
    source: 'shell',
  });
  assertEquals(resolveSupabaseTarget({}, local), {
    ok: true,
    target: { url: local.SUPABASE_URL, serviceRoleKey: 'local-key' },
    source: '.env',
  });
  assertEquals(resolveSupabaseTarget({}, remote).ok, false);
  assertEquals(resolveSupabaseTarget({ SUPABASE_URL: local.SUPABASE_URL }, remote).ok, false);
  assertEquals(
    resolveSupabaseTarget({ SUPABASE_SERVICE_ROLE_KEY: 'local-key' }, local).ok,
    false,
  );
  assertEquals(resolveSupabaseTarget({}, {}).ok, false);
});

Deno.test('buildTestSaleStartDate keeps every notification type sendable for five minutes', () => {
  const starts = [
    '2026-12-01T05:00:00.000Z',
    '2026-12-01T14:59:59.999Z',
    '2026-12-01T15:00:00.000Z',
    '2026-12-01T10:55:30.500Z',
  ].map((iso) => new Date(iso));

  for (const now of starts) {
    const saleStartDate = buildTestSaleStartDate(now);
    for (const type of NOTIFICATION_TYPE_VALUES) {
      for (const elapsedMs of [0, 5 * 60 * 1000]) {
        const at = new Date(now.getTime() + elapsedMs);
        assert(
          isWithinSendWindow(type, saleStartDate, at),
          `${type} at ${at.toISOString()} for sale ${saleStartDate.toISOString()}`,
        );
      }
    }
  }
});

Deno.test('isWellFormedChannelToken rejects characters that cannot go into a header', () => {
  assert(isWellFormedChannelToken('abcDEF012+/=._-'));
  assert(!isWellFormedChannelToken(''));
  assert(!isWellFormedChannelToken('abc\ndef'));
  assert(!isWellFormedChannelToken('abc def'));
  assert(!isWellFormedChannelToken('abc\u0000'));
});

Deno.test('parsePort accepts only plain decimal port numbers', () => {
  assertEquals(parsePort('8090'), 8090);
  assertEquals(parsePort('65535'), 65535);
  assertEquals(parsePort('65536'), null);
  assertEquals(parsePort('0'), null);
  assertEquals(parsePort('0x1f90'), null);
  assertEquals(parsePort('1e3'), null);
  assertEquals(parsePort(' 8090'), null);
  assertEquals(parsePort(undefined), null);
});
