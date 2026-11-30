import { DomainError } from '@nickhosting/core';
import type { PlatformActivity } from '@nickhosting/server-management';
import { expect, it, vi } from 'vitest';
import { inspectRecentCrash, startupReport } from './satisfactory-diagnostics.js';

const now = new Date('2026-03-03T17:00:00Z');
const time = (minutes: number) => new Date(now.getTime() + minutes * 60000);
function activity(action: string, minutes: number, fields: Partial<PlatformActivity> = {}) {
  return {
    action,
    kind: 'job' as const,
    state: 'succeeded' as const,
    createdAt: time(minutes),
    updatedAt: time(minutes),
    completedAt: time(minutes),
    errorCode: null,
    metadata: {},
    ...fields,
  };
}
it('correlates contemporaneous activity without exporting free-form fields, identifiers or later changes', () => {
  const events = [
    activity('satisfactory-content', -11),
    activity('satisfactory.options.updated', -9, { kind: 'audit', metadata: { keys: ['secret'] } }),
    activity('server.files.completed', -7, {
      kind: 'audit',
      metadata: { action: 'edit', path: 'FactoryGame/Saved/Config/secret.ini', actor: 'secret' },
    }),
    activity('server.files.completed', -6, {
      kind: 'audit',
      metadata: { action: 'download', path: 'FactoryGame/Mods/secret.zip' },
    }),
    activity('server.sftp.password_revealed', -5, {
      kind: 'audit',
      metadata: { credentialUsername: 'secret' },
    }),
    activity('start', -3, { state: 'failed', errorCode: 'secret' }),
    activity('configure', -1),
    activity('reinstall', -3 * 24 * 60),
  ];
  const report = startupReport(events, { status: 'notInspected', at: null }, now, false);
  expect(report.startup).toEqual({
    kind: 'failedStart',
    at: time(-3).toISOString(),
    errorCode: null,
  });
  expect(report.changes.map((e) => e.kind)).toEqual(['configurationFiles', 'settings', 'mods']);
  expect(JSON.stringify(report)).not.toContain('secret');
});
it('correlates SML and Linux game configuration writes without exporting names or counting similarly prefixed folders', () => {
  const changes = [
    'FactoryGame/Configs/Secret.cfg',
    '.config/Epic/FactoryGame/Saved/Config/LinuxServer/Game.ini',
    'FactoryGame/Configs-old/Secret.cfg',
  ].map((path) =>
    activity('server.files.completed', -1, { kind: 'audit', metadata: { action: 'edit', path } }),
  );
  const result = startupReport(changes, { status: 'notInspected', at: null }, now, false);
  expect(result.changes).toEqual([
    { kind: 'configurationFiles', at: time(-1).toISOString(), outcome: 'succeeded', count: 2 },
  ]);
  expect(JSON.stringify(result)).not.toContain('Secret');
});
it('requires a nearby start with no intervening stop to associate a native crash', () => {
  const observation = { status: 'checked' as const, at: time(-1).toISOString() };
  expect(startupReport([activity('restart', -5)], observation, now, false).startup?.kind).toBe(
    'crashNearStart',
  );
  expect(
    startupReport([activity('restart', -5), activity('stop', -2)], observation, now, false).startup,
  ).toBeNull();
  expect(startupReport([activity('start', -28)], observation, now, false).startup).toBeNull();
  expect(
    startupReport(
      [activity('start', -2, { state: 'uncertain', errorCode: 'game_not_ready' })],
      { status: 'checked', at: null },
      now,
      false,
    ).startup,
  ).toMatchObject({ kind: 'unconfirmedStart', errorCode: 'game_not_ready' });
});
it('includes only the time of a real crash context and never traverses an unsafe folder', async () => {
  const dir = (name: string, is_file = false, is_symlink = false) => ({
    name,
    is_file,
    is_symlink,
    modified_at: time(-1).toISOString(),
  });
  const list = vi.fn(async (path: string) => {
    const files: Record<string, ReturnType<typeof dir>[]> = {
      '': [dir('FactoryGame')],
      FactoryGame: [dir('Saved')],
      'FactoryGame/Saved': [dir('Crashes')],
      'FactoryGame/Saved/Crashes': [
        dir('UECC-Linux-secret'),
        dir('UECC-Linux-link', false, true),
        dir('../secret'),
      ],
      'FactoryGame/Saved/Crashes/UECC-Linux-secret': [dir('CrashContext.runtime-xml', true)],
    };
    if (!(path in files)) throw new Error('unsafe');
    return files[path] ?? [];
  });
  const result = await inspectRecentCrash(list, now.getTime());
  expect(result).toEqual({ status: 'checked', at: time(-1).toISOString() });
  expect(list.mock.calls).toHaveLength(5);
  expect(
    await inspectRecentCrash(async () => {
      throw new DomainError('forbidden');
    }, now.getTime()),
  ).toEqual({ status: 'notInspected', at: null });
});
