import { DomainError } from '@nickhosting/core';
import { Hono } from 'hono';
import { PNG } from 'pngjs';
import { afterEach, expect, it, vi } from 'vitest';
import type { createOpenworldPlayerChannel } from '../../../packages/server-management/src/openworld-player-channel.js';
import type { Variables } from './app.js';
import { registerOpenworldThumbnailRoute } from './openworld-screenshot-thumbnails.js';
import type { ServerRouteOptions } from './servers.js';

const original = PNG.sync.write(new PNG({ width: 640, height: 360, fill: true }));
const names = ['one.png', 'two.png', 'three.png'];
afterEach(() => vi.restoreAllMocks());

function gallery(beforeDownload?: () => Promise<void>) {
  const app = new Hono<{ Variables: Variables }>();
  const files = names.map((name) => ({ name, bytes: original.byteLength, mtimeMs: 1 }));
  const downloads: string[] = [];
  const state = { allowed: true, binding: 'first' };
  const channel: ReturnType<typeof createOpenworldPlayerChannel> = {
    async withReadAccess(_who, serverId, grant, work) {
      if (grant !== 'screenshots' || !state.allowed) throw new DomainError('forbidden');
      const origin = 'https://native.invalid';
      const result = await work(
        {
          serverId,
          origin,
          binding: state.binding,
          version: '1',
          processKey: state.binding,
          liveKey: state.binding,
          reason: null,
        },
        (read) => read(origin, 'test', AbortSignal.timeout(8000)),
      );
      if (!state.allowed) throw new DomainError('forbidden');
      return result;
    },
    read: () => {
      throw new Error('Unexpected read channel');
    },
    mutate: () => {
      throw new Error('Unexpected write');
    },
  };
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/live/screenshots') return Response.json({ files });
    if (url.pathname !== '/api/live/screenshot') throw new Error('Unexpected native request');
    downloads.push(url.searchParams.get('name') ?? '');
    await beforeDownload?.();
    return new Response(Uint8Array.from(original), { headers: { 'content-type': 'image/png' } });
  };
  app.onError((error) => {
    if (!(error instanceof DomainError)) throw error;
    return new Response(error.code, { status: error.status });
  });
  registerOpenworldThumbnailRoute(
    app,
    {
      db: {} as ServerRouteOptions['db'],
      principal: async () => ({
        actorUserId: 'user',
        subjectUserId: 'user',
        role: 'user',
        sessionType: 'regular',
        ownerElevation: false,
      }),
    },
    channel,
    fetcher,
  );
  function request(name: string, etag?: string) {
    const query = new URLSearchParams({ name, bytes: String(original.byteLength), mtimeMs: '1' });
    return app.request(`/v1/servers/game/openworld/screenshots/thumbnail?${query}`, {
      headers: etag ? { 'if-none-match': etag } : undefined,
    });
  }
  return { request, files, downloads, state };
}

it('overlaps distinct downloads while sharing duplicate cold requests', async () => {
  const release = Promise.withResolvers<void>();
  const { request, downloads } = gallery(() => release.promise);
  const pending = Promise.all(
    ['one.png', 'one.png', 'two.png', 'three.png'].map((name) => request(name)),
  );
  try {
    await vi.waitFor(() => expect(downloads.toSorted()).toEqual(['one.png', 'two.png']));
  } finally {
    release.resolve();
  }
  const responses = await pending;
  expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200]);
  expect(downloads.toSorted()).toEqual([...names].sort());
});

it('reuses prepared revisions and revalidates conditional reads after access or revision changes', async () => {
  const start = Date.now();
  const now = vi.spyOn(Date, 'now').mockReturnValue(start);
  const { request, downloads, files, state } = gallery();
  const first = await request('one.png');
  expect(first.status).toBe(200);
  const etag = first.headers.get('etag');
  if (!etag) throw new Error('Missing thumbnail ETag');
  expect(first.headers.get('cache-control')).toContain('private');
  expect(first.headers.get('cache-control')).toContain('no-cache');
  now.mockReturnValue(start + 120_000);
  expect((await request('one.png')).status).toBe(200);
  const unchanged = await request('one.png', etag);
  expect(unchanged.status).toBe(304);
  expect(await unchanged.text()).toBe('');
  expect(downloads).toEqual(['one.png']);
  state.allowed = false;
  expect((await request('one.png', etag)).status).toBe(403);
  state.allowed = true;
  state.binding = 'replacement';
  expect((await request('one.png')).status).toBe(200);
  expect(downloads).toEqual(['one.png', 'one.png']);
  files.shift();
  now.mockReturnValue(start + 240_000);
  expect((await request('one.png', etag)).status).toBe(404);
  expect(downloads).toEqual(['one.png', 'one.png']);
});

it('confirms that the same revision still exists after downloading its original', async () => {
  const release = Promise.withResolvers<void>();
  const { request, files, downloads } = gallery(() => release.promise);
  const pending = request('one.png');
  try {
    await vi.waitFor(() => expect(downloads).toEqual(['one.png']));
    files.shift();
  } finally {
    release.resolve();
  }
  expect((await pending).status).toBe(404);
});
