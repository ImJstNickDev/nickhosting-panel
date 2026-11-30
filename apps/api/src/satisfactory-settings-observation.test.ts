import { expect, it } from 'vitest';
import type { SatisfactoryApi } from '../../../games/satisfactory/src/api.js';
import { mergeOfflineSnapshots } from '../../../games/satisfactory/src/offline-snapshots.js';
import { readAdvancedForSession } from '../../../games/satisfactory/src/settings-observation.js';
import { projectSettingsObservations } from './satisfactory-settings-observation.js';

const advanced = {
  data: { creativeModeEnabled: true, advancedGameSettings: { Rule: 'True' } },
  extra: 'private',
};
const old = {
  GetAdvancedGameSettings: { observedAt: 100, body: advanced, sessionName: 'Factory' },
  GetServerOptions: {
    observedAt: 99,
    body: { data: { serverOptions: { Weather: '1' }, pendingServerOptions: {} }, extra: 'private' },
  },
  privateCredential: { observedAt: 100, body: { token: 'unrelated-secret' } },
};
it('projects only bounded native setting observations and preserves an explicitly associated session', () => {
  const view = projectSettingsObservations(old, 200);
  expect(view.advanced).toEqual({
    creativeModeEnabled: true,
    advancedGameSettings: { Rule: 'True' },
    sessionName: 'Factory',
    observedAt: new Date(100).toISOString(),
  });
  expect(view.options).toEqual({
    serverOptions: { Weather: '1' },
    pendingServerOptions: {},
    observedAt: new Date(99).toISOString(),
  });
  expect(JSON.stringify(view)).not.toContain('private');
  expect(JSON.stringify(view)).not.toContain('secret');
});
it('leaves legacy or standalone advanced settings unbound even with other session observations', () => {
  const updated = mergeOfflineSnapshots(old, [
    {
      key: 'a'.repeat(64),
      tokenKey: 'b'.repeat(64),
      expiresAt: 300_201,
      observedAt: { GetAdvancedGameSettings: 201 },
      responses: { GetAdvancedGameSettings: JSON.stringify(advanced) },
    },
  ]);
  expect(projectSettingsObservations(updated, 201).advanced?.sessionName).toBeNull();
  expect(
    projectSettingsObservations(
      { GetAdvancedGameSettings: { observedAt: 99999, body: advanced } },
      200,
    ).advanced,
  ).toBeNull();
});

it('keeps successful settings read-only if the world switched or stopped answering during the observation', async () => {
  const settings = { creativeModeEnabled: true, advancedGameSettings: {} };
  for (const last of ['Other factory', null]) {
    const calls: string[] = [];
    const observed = await readAdvancedForSession(
      {
        advancedSettings: async () => {
          calls.push('settings');
          return settings;
        },
        state: async () => {
          calls.push('state');
          if (!last) throw new Error('offline');
          return { isGameRunning: true, activeSessionName: last } as Awaited<
            ReturnType<SatisfactoryApi['state']>
          >;
        },
      },
      { isGameRunning: true, activeSessionName: 'Factory' },
    );
    expect(observed).toEqual({ settings, sessionName: null });
    expect(calls).toEqual(['settings', 'state']);
  }
});
