import { assert, assertEquals } from 'std/assert/mod.ts';
import {
  checkJobTarget,
  confirmLineChannel,
  isLocalSupabaseUrl,
  type JobTarget,
  type LineChannelConfirmationDeps,
} from '../local-run-guard.ts';

const PRODUCTION_URL = 'https://example.supabase.co';
const LOCAL_URL = 'http://127.0.0.1:54321';

Deno.test('isLocalSupabaseUrl は 127.0.0.1 か localhost の http だけを受け付ける', () => {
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

Deno.test('checkJobTarget', async (t) => {
  await t.step('Cloud Run のジョブの中なら、SUPABASE_URL によらず実行する', () => {
    for (const url of [PRODUCTION_URL, LOCAL_URL, undefined]) {
      assertEquals(
        checkJobTarget({ runsInCloudRunJob: true, supabase: { url, serviceRoleKey: 'key' } }, {}),
        { kind: 'cloud_run_job' },
      );
    }
  });

  await t.step('Cloud Run のジョブの外で、SUPABASE_URL がローカルなら実行する', () => {
    assertEquals(
      checkJobTarget({ runsInCloudRunJob: false, supabase: { url: LOCAL_URL } }, {}),
      { kind: 'local' },
    );
  });

  await t.step('Cloud Run のジョブの外で、SUPABASE_URL がローカルでなければ止める', () => {
    for (const url of [PRODUCTION_URL, 'http://host.docker.internal:54321', undefined, '']) {
      assertEquals(
        checkJobTarget({ runsInCloudRunJob: false, supabase: { url } }, {}).kind,
        'refused',
      );
    }
  });

  await t.step('.env に CLOUD_RUN_JOB があれば止める', () => {
    assertEquals(
      checkJobTarget(
        { runsInCloudRunJob: true, supabase: { url: PRODUCTION_URL } },
        { CLOUD_RUN_JOB: 'collect-tickets' },
      ).kind,
      'refused',
    );
  });
});

Deno.test('confirmLineChannel', async (t) => {
  const createDeps = (overrides: Partial<LineChannelConfirmationDeps> = {}) => {
    const calls = { getBotInfo: 0, confirm: 0, print: [] as string[] };
    const deps: LineChannelConfirmationDeps = {
      getBotInfo: () => {
        calls.getBotInfo++;
        return Promise.resolve({ displayName: 'テスト用', basicId: '@test' });
      },
      confirm: () => {
        calls.confirm++;
        return true;
      },
      print: (message) => {
        calls.print.push(message);
      },
      ...overrides,
    };
    return { deps, calls };
  };

  await t.step('Cloud Run のジョブの中では、チャネルを取得も確認もせずに実行する', async () => {
    const { deps, calls } = createDeps();
    assertEquals(await confirmLineChannel({ kind: 'cloud_run_job' }, deps), {
      kind: 'cloud_run_job',
    });
    assertEquals(calls, { getBotInfo: 0, confirm: 0, print: [] });
  });

  await t.step('止めると決まっていれば、チャネルを取得せずに止めたままにする', async () => {
    const { deps, calls } = createDeps();
    const refused: JobTarget = { kind: 'refused', reason: 'not local' };
    assertEquals(await confirmLineChannel(refused, deps), refused);
    assertEquals(calls, { getBotInfo: 0, confirm: 0, print: [] });
  });

  await t.step('手元では、チャネルを表示して確認できたときだけ実行する', async () => {
    const { deps, calls } = createDeps();
    assertEquals(await confirmLineChannel({ kind: 'local' }, deps), { kind: 'local' });
    assertEquals(calls.getBotInfo, 1);
    assertEquals(calls.confirm, 1);
    assert(calls.print[0].includes('テスト用（@test）'));
  });

  await t.step('手元で確認できなければ止める', async () => {
    const { deps } = createDeps({ confirm: () => false });
    assertEquals((await confirmLineChannel({ kind: 'local' }, deps)).kind, 'refused');
  });

  await t.step('手元でチャネルを取得できなければ、確認せずに止める', async () => {
    const { deps, calls } = createDeps({
      getBotInfo: () => Promise.reject(new Error('LINE bot info request failed: 401')),
    });
    assertEquals((await confirmLineChannel({ kind: 'local' }, deps)).kind, 'refused');
    assertEquals(calls.confirm, 0);
  });
});
