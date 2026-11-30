import { readArchiveFile, visitArchive } from '@nickhosting/content-providers';
import { DomainError } from '@nickhosting/core';
import type { ServerFile } from '@nickhosting/pterodactyl-adapter';
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import { blueprintSessionDirectory } from '../../../games/satisfactory/src/blueprints.js';
import type { Variables } from './app.js';
import { registerSatisfactoryBlueprintRoutes } from './satisfactory-blueprints.js';
import type { ServerRouteOptions } from './servers.js';

const file = (name: string, is_file = true, is_symlink = false) =>
  ({
    name,
    is_file,
    is_symlink,
    size: 3,
    mode: 'rw-r--r--',
    mode_bits: '644',
    mimetype: 'application/octet-stream',
    created_at: '2026-11-30T00:00:00Z',
    modified_at: '2026-11-30T00:00:00Z',
  }) satisfies ServerFile;

function archiveFixture(children: ServerFile[], game = 'satisfactory', permitted = true) {
  const directory = blueprintSessionDirectory('Session A');
  if (!directory) throw Error('Invalid test directory');
  const directories = new Map<string, ServerFile[]>();
  let parent = '';
  for (const component of directory.split('/')) {
    directories.set(parent, [file(component, false)]);
    parent = [parent, component].filter(Boolean).join('/');
  }
  directories.set(directory, children);
  const listFiles = vi.fn(async (_id: string, path: string) => directories.get(path) ?? []);
  const downloadFile = vi.fn(async () => ({ body: new Response('123').body }));
  const query = {
    select: () => query,
    where: () => query,
    executeTakeFirst: async () => ({ game_id: game }),
  };
  const db = { selectFrom: () => query };
  const principal = async () => ({});
  const authorizeTransfer = vi.fn(async () => {});
  const access = vi.fn(
    async (
      _who: unknown,
      _server: string,
      _write: boolean,
      work: (id: string, connection: unknown, who: unknown, server: unknown) => unknown,
      _timing: unknown,
      grant: string,
    ) => {
      if (!permitted || grant !== 'files.read') throw new DomainError('forbidden');
      return work('provider', db, {}, { name: 'fixture', mapping_id: 'mapped' });
    },
  );
  const app = new Hono<{ Variables: Variables }>();
  app.onError((error, c) =>
    c.json(
      { error: error instanceof DomainError ? error.code : 'internal' },
      error instanceof DomainError ? (error.status as 400) : 500,
    ),
  );
  registerSatisfactoryBlueprintRoutes(app, {
    principal,
    management: async () => ({ access, authorizeTransfer, adapter: { listFiles, downloadFile } }),
  } as unknown as ServerRouteOptions);
  return {
    request: (name = 'Città', session = 'Session A') =>
      app.request(
        `/v1/servers/id/satisfactory/blueprints/archive?${new URLSearchParams({ session, name })}`,
      ),
    access,
    listFiles,
    downloadFile,
    authorizeTransfer,
  };
}

describe('blueprint archive', () => {
  it.each([true, false])(
    'streams precisely the current files when companion exists=%s',
    async (withConfig) => {
      const entries = [file('Città.sbp'), file('Città.save'), file('Other.SBP')];
      if (withConfig) entries.push(file('Città.SBPCFG'));
      const f = archiveFixture(entries),
        response = await f.request();
      expect(response.status).toBe(200);
      expect(response.headers.get('content-disposition')).toContain(
        "filename*=UTF-8''Citt%C3%A0.zip",
      );
      const names: string[] = [];
      await visitArchive(Buffer.from(await response.arrayBuffer()), async (entry) => {
        names.push(entry.path);
        expect((await readArchiveFile(entry, 100)).toString()).toBe('123');
      });
      expect(names).toEqual(withConfig ? ['Città.sbp', 'Città.SBPCFG'] : ['Città.sbp']);
      expect(f.authorizeTransfer.mock.calls.length).toBeGreaterThanOrEqual(names.length);
    },
  );
  it.each([
    [[file('Città.SBPCFG')], 404],
    [[file('Città.sbp'), file('Città.SBP')], 409],
    [[file('Città.sbp'), file('Città.sbpcfg', false)], 409],
    [[file('Città.sbp', true, true)], 403],
  ] as const)('rejects unusable selections before opening bytes', async (entries, status) => {
    const f = archiveFixture([...entries]);
    expect((await f.request()).status).toBe(status);
    expect(f.downloadFile).not.toHaveBeenCalled();
  });
  it('scopes names, game identity and file permission before provider I/O', async () => {
    const f = archiveFixture([]);
    expect((await f.request('../escape')).status).toBe(400);
    expect((await f.request('Città', '../outside')).status).toBe(400);
    expect(f.access).not.toHaveBeenCalled();
    for (const [game, access, status] of [
      ['minecraft', true, 404],
      ['satisfactory', false, 403],
    ] as const) {
      const wrong = archiveFixture([], game, access);
      expect((await wrong.request()).status).toBe(status);
      expect(wrong.listFiles).not.toHaveBeenCalled();
    }
  });
});
