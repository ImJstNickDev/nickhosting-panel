import { createHash, randomUUID } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import type { SatisfactoryRecoveryPoint } from '../../../games/satisfactory/src/recovery.js';
import { satisfactoryServerSaves } from '../../../games/satisfactory/src/world-paths.js';
import { sampleWorldFile } from '../../web/tests/fixtures/satisfactory-save-file.js';
import { compressedTar, type TarMember } from './satisfactory-recovery-fixture.js';
import { verifyRecoveryArchive } from './satisfactory-recovery-verifier.js';

const root = './mountdata/test-assets/verify-' + randomUUID();
afterEach(() => rm(root, { recursive: true, force: true }));
const world = sampleWorldFile('Oil');
const point: SatisfactoryRecoveryPoint = {
  version: 1,
  preset: 'worlds',
  observedAt: new Date().toISOString(),
  gameBuild: 506000,
  lockedMods: null,
  modProfileId: null,
  modRevision: null,
  groups: [{ id: 'worlds', files: 1, bytes: world.length }],
};
const path = satisfactoryServerSaves + '/Factory.sav';
async function verify(
  bytes: Buffer,
  overrides: Partial<Parameters<typeof verifyRecoveryArchive>[0]> = {},
) {
  const hash = createHash('sha1').update(bytes).digest('hex');
  const result = await verifyRecoveryArchive({
    root,
    diskPolicy: { minimumFreeBytes: 0, minimumFreePercent: 0 },
    bytes: bytes.length,
    checksum: 'sha1:' + hash,
    point,
    authorize: async () => {},
    signal: new AbortController().signal,
    download: async () => ({
      body: new Response(new Uint8Array(bytes)).body!,
      contentLength: bytes.length,
    }),
    ...overrides,
  });
  expect(await readdir(root).catch(() => [])).toEqual([]);
  return result;
}
it('checks real Wings SHA-1 bytes, relative tar roots, isolated restored files and native world headers', async () => {
  const bytes = await compressedTar([
    [{ name: './', type: 'directory' }],
    [{ name: './' + path }, world],
  ]);
  expect(await verify(bytes)).toEqual({
    status: 'verified',
    files: 1,
    bytes: world.length,
    checkedHeaders: 1,
    unsupportedHeaders: 0,
  });
  expect((await verify(bytes, { checksum: 'sha1:' + '0'.repeat(40) })).status).toBe(
    'checksum-mismatch',
  );
  expect(
    (
      await verify(bytes, {
        point: { ...point, groups: [{ id: 'worlds', files: 2, bytes: world.length }] },
      })
    ).status,
  ).toBe('inventory-mismatch');
  expect((await verify(Buffer.from('other format'))).status).toBe('unsupported-format');
  const future = Buffer.from(world);
  future.writeInt32LE(99, 0);
  expect((await verify(await compressedTar([[{ name: path }, future]]))).status).toBe('incomplete');
  const broken = Buffer.from(world);
  broken.writeInt32LE(-1234, 4);
  expect((await verify(await compressedTar([[{ name: path }, broken]]))).status).toBe(
    'invalid-save',
  );
});
it.each(['link', 'absolute', 'parent', 'duplicate'] as const)(
  'rejects %s entries and cleans compressed and expanded bytes',
  async (reason) => {
    const member: TarMember =
      reason === 'link'
        ? { name: 'link', type: 'symlink', linkname: path }
        : { name: reason === 'absolute' ? '/other' : reason === 'parent' ? '../other' : path };
    const tar = await compressedTar([[{ name: path }, world], [member]]);
    expect((await verify(tar)).status).toBe('invalid-archive');
  },
);
it('propagates revoked authorization and removes its private stage', async () => {
  const bytes = await compressedTar([[{ name: path }, world]]);
  const authorize = vi
    .fn()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValue(new Error('revoked'));
  await expect(verify(bytes, { authorize })).rejects.toThrow('revoked');
  expect(await readdir(root)).toEqual([]);
});

it('compares the restored mod lock with the checkpoint and never returns mod identities', async () => {
  const lock = Buffer.from(
    JSON.stringify({
      version: 1,
      mods: { Example: { version: '1.2.3', dependencies: null, targets: {} } },
    }),
  );
  const archive = await compressedTar([
    [{ name: 'FactoryGame/Mods/nick_hosting-lock.json' }, lock],
  ]);
  const mods: SatisfactoryRecoveryPoint = {
    ...point,
    preset: 'mods',
    groups: [{ id: 'mods', files: 1, bytes: lock.length }],
    lockedMods: [{ reference: 'Example', version: '1.2.3' }],
  };
  const good = await verify(archive, { point: mods });
  expect(good.status).toBe('verified');
  expect(JSON.stringify(good)).not.toContain('Example');
  expect(
    (
      await verify(archive, {
        point: { ...mods, lockedMods: [{ reference: 'Example', version: '1.2.4' }] },
      })
    ).status,
  ).toBe('inventory-mismatch');
});
