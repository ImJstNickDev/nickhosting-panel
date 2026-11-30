import type { SecretCodec } from '@nickhosting/core';
import type { Database } from '@nickhosting/database';
import type { Kysely } from 'kysely';
import { readOfflineSnapshots } from '../../../games/satisfactory/src/offline-snapshots.js';

export function projectSettingsObservations(value: unknown, now: number) {
  const observations = readOfflineSnapshots(value);
  function historical(operation: 'GetServerOptions' | 'GetAdvancedGameSettings') {
    const item = observations[operation];
    if (!item || item.observedAt < 0 || item.observedAt > now + 5000) return null;
    return {
      ...(item.body.data as Record<string, unknown>),
      observedAt: new Date(item.observedAt).toISOString(),
      ...(operation === 'GetAdvancedGameSettings' ? { sessionName: item.sessionName ?? null } : {}),
    };
  }
  return {
    options: historical('GetServerOptions'),
    advanced: historical('GetAdvancedGameSettings'),
  };
}

export async function satisfactorySettingsObservation(
  db: Kysely<Database>,
  codec: SecretCodec,
  id: string,
) {
  const name = `gateway.satisfactory.observations.${id}`;
  const stored = await db
    .selectFrom('encrypted_secrets')
    .select('envelope')
    .where('name', '=', name)
    .executeTakeFirst();
  return projectSettingsObservations(
    stored ? JSON.parse(codec.decrypt(stored.envelope, name)) : {},
    Date.now(),
  );
}
