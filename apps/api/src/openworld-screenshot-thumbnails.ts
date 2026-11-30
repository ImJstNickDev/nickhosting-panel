import { createHash } from 'node:crypto';
import { DomainError } from '@nickhosting/core';
import type { Hono } from 'hono';
import {
  openworldScreenshot,
  openworldScreenshots,
  screenshotRevision,
  screenshotRevisionExists,
} from '../../../games/openworld/src/screenshots.js';
import type { createOpenworldPlayerChannel } from '../../../packages/server-management/src/openworld-player-channel.js';
import { sharedReads } from '../../../packages/server-management/src/openworld-telemetry.js';
import type { Variables } from './app.js';
import { createScreenshotIndex } from './openworld-screenshots.js';
import { resizeOpenworldScreenshot } from './openworld-thumbnail-resize.js';
import type { ServerRouteOptions } from './servers.js';

export { resizeOpenworldScreenshot };

export function registerOpenworldThumbnailRoute(
  app: Hono<{ Variables: Variables }>,
  options: Pick<ServerRouteOptions, 'db' | 'principal'>,
  channel: ReturnType<typeof createOpenworldPlayerChannel>,
  fetcher = fetch,
  readIndex = createScreenshotIndex(),
) {
  const previews = sharedReads<{ image: Uint8Array<ArrayBuffer>; etag: string }>(64, Date.now, 0);
  let active = 0;
  const queue: Array<() => void> = [];
  app.get('/v1/servers/:id/openworld/screenshots/thumbnail', async (c) => {
    c.header('cache-control', 'private, no-store');
    const who = await options.principal(c);
    const ref = screenshotRevision.safeParse(c.req.query());
    if (!ref.success) throw new DomainError('validation_failed');
    const { name, bytes, mtimeMs } = ref.data;
    const output = await channel.withReadAccess(
      who,
      c.req.param('id'),
      'screenshots',
      async (scope, readNative) => {
        const index = await readIndex(scope.liveKey, () =>
          readNative((origin, token, signal) =>
            openworldScreenshots(origin, token, signal, fetcher),
          ),
        );
        if (!screenshotRevisionExists(index.files, ref.data)) throw new DomainError('not_found');
        return previews.get(
          JSON.stringify([scope.liveKey, name, mtimeMs, bytes]),
          24 * 60 * 60_000,
          async () => {
            if (active >= 2) {
              if (queue.length >= 32) throw new DomainError('rate_limited');
              await new Promise<void>((resolve) => queue.push(resolve));
            } else active++;
            try {
              // Start the native timeout when a slot opens. Queued work holds no PNG buffers.
              const original = await readNative(async (origin, token, signal) => {
                const image = await openworldScreenshot(origin, token, signal, name, fetcher);
                if (image.byteLength !== bytes) throw new DomainError('not_found');
                const confirmed = await openworldScreenshots(origin, token, signal, fetcher);
                if (!screenshotRevisionExists(confirmed.files, ref.data))
                  throw new DomainError('not_found');
                return image;
              });
              const image = await resizeOpenworldScreenshot(original);
              const etag = `"${createHash('sha256').update(image).digest('base64url')}"`;
              return { image, etag };
            } finally {
              const next = queue.shift();
              if (next) next();
              else active--;
            }
          },
        );
      },
    );
    c.header('cache-control', 'private, no-cache');
    c.header('etag', output.etag);
    if (
      c.req
        .header('if-none-match')
        ?.split(',')
        .some((tag) => tag.trim().replace(/^W\//, '') === output.etag || tag.trim() === '*')
    )
      return c.body(null, 304);
    c.header('content-type', 'image/png');
    c.header('x-content-type-options', 'nosniff');
    c.header('content-security-policy', "default-src 'none'; sandbox");
    return c.body(output.image);
  });
}
