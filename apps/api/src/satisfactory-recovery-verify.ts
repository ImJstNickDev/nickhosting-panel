import { DomainError } from '@nickhosting/core';
import { getSettings } from '@nickhosting/database';
import { getServerPermissionKeys } from '@nickhosting/server-management';
import type { Hono } from 'hono';
import { z } from 'zod';
import { confirmedRecoveryPoints } from '../../../packages/server-management/src/recovery-points.js';
import type { Variables } from './app.js';
import { verifyRecoveryArchive } from './satisfactory-recovery-verifier.js';
import type { ServerRouteOptions } from './servers.js';

const additionalGrants = ['backups.read', 'game.satisfactory.diagnostics.read'] as const;

export function registerSatisfactoryRecoveryVerification(
  app: Hono<{ Variables: Variables }>,
  options: Pick<ServerRouteOptions, 'db' | 'env' | 'principal' | 'acquireUploadSlot'> &
    Partial<Pick<ServerRouteOptions, 'management'>>,
) {
  app.post('/v1/servers/:id/satisfactory/backups/:backupId/verify', async (c) => {
    const serverId = c.req.param('id'),
      result = z.uuid().safeParse(c.req.param('backupId'));
    if (!result.success) throw new DomainError('validation_failed');
    const actor = await options.principal(c);
    if (!options.management) throw new DomainError('integration_unavailable');
    const service = await options.management();
    const scope = await service.access(
      actor,
      serverId,
      false,
      async (identifier, db, current, server) => {
        const keys = await getServerPermissionKeys(db, current, server);
        if (!additionalGrants.every((k) => keys.includes(k))) throw new DomainError('forbidden');
        const backup = await service.adapter.getBackup(identifier, result.data);
        const point = (await confirmedRecoveryPoints(db, server.id, [backup])).get(result.data);
        if (backup.uuid !== result.data || !point || !backup.checksum)
          throw new DomainError('conflict');
        return {
          server,
          identifier,
          point,
          backup: { bytes: backup.bytes, checksum: backup.checksum },
        };
      },
      undefined,
      'backups.download',
    );
    const authorize = () =>
      service.authorizeTransfer(
        actor,
        serverId,
        false,
        options.db,
        undefined,
        scope.server,
        false,
        'backups.download',
        additionalGrants,
      );
    const { values } = await getSettings(options.db, options.env);
    const release = options.acquireUploadSlot(),
      signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(15 * 60 * 1000)]);
    try {
      const verification = await verifyRecoveryArchive({
        root: values.fileOperationsRoot,
        diskPolicy: {
          minimumFreeBytes: values.fileOperationsFreeBytes,
          minimumFreePercent: values.fileOperationsFreePercent,
        },
        ...scope.backup,
        point: scope.point,
        signal,
        authorize,
        download: () =>
          service.adapter.downloadBackup(scope.identifier, result.data, {
            authorize,
            signal,
            maxBytes: scope.backup.bytes,
          }),
      });
      await authorize();
      c.header('cache-control', 'no-store');
      return c.json(verification);
    } finally {
      release();
    }
  });
}
