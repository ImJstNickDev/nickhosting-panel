import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, open, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { assertContentDiskSpace, type ContentDiskPolicy } from '@nickhosting/content-providers';
import { DomainError } from '@nickhosting/core';
import { satisfactoryBackupPresets } from '../../../games/satisfactory/src/backup-presets.js';
import { isSatisfactoryServerSettings } from '../../../games/satisfactory/src/fileman.js';
import { satisfactoryModLockSchema } from '../../../games/satisfactory/src/mods-model.js';
import type {
  RecoveryVerification,
  SatisfactoryRecoveryPoint,
} from '../../../games/satisfactory/src/recovery.js';
import {
  parseSaveHeader,
  saveHeaderReadLimit,
} from '../../../games/satisfactory/src/viewers/save-header.js';
import {
  satisfactorySaveDirectory,
  satisfactoryServerSaves,
} from '../../../games/satisfactory/src/world-paths.js';
import { satisfactoryRecoveryGroup } from '../../../packages/server-management/src/satisfactory-recovery.js';
import {
  fileArchiveCompressedLimit,
  fileArchiveExpandedLimit,
  fileOperationStageRoot,
  stageFileArchive,
} from './file-operations.js';

async function prefix(path: string, limit: number) {
  const file = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(limit);
    const { bytesRead } = await file.read(buffer, 0, limit, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

export async function verifyRecoveryArchive(input: {
  root: string;
  diskPolicy: ContentDiskPolicy;
  bytes: number;
  checksum: string;
  point: SatisfactoryRecoveryPoint;
  signal: AbortSignal;
  authorize(): Promise<void>;
  download(): Promise<{ body: ReadableStream<Uint8Array>; contentLength?: number }>;
}): Promise<RecoveryVerification> {
  const report: RecoveryVerification = {
    status: 'verified',
    files: 0,
    bytes: 0,
    checkedHeaders: 0,
    unsupportedHeaders: 0,
  };
  const finish = (status: RecoveryVerification['status']) => ({ ...report, status });
  if (
    !Number.isSafeInteger(input.bytes) ||
    input.bytes <= 0 ||
    input.bytes > fileArchiveCompressedLimit ||
    input.point.groups.reduce((n, g) => n + g.bytes, 0) > fileArchiveExpandedLimit
  )
    return finish('limit-exceeded');
  const match = /^(sha1|sha256):([a-f0-9]+)$/i.exec(input.checksum);
  if (!match?.[1] || match[2]?.length !== (match[1].toLowerCase() === 'sha1' ? 40 : 64))
    return finish('unsupported-checksum');
  const preset = satisfactoryBackupPresets.find((p) => p.id === input.point.preset);
  if (!preset) return finish('inventory-mismatch');
  const root = await fileOperationStageRoot(input.root);
  await assertContentDiskSpace(root, input.bytes, input.diskPolicy);
  const stage = await mkdtemp(join(root, 'verify-backup-'));
  try {
    const archive = join(stage, 'backup.tar.gz'),
      restored = join(stage, 'restored');
    const hash = createHash(match[1].toLowerCase());
    await input.authorize();
    const download = await input.download();
    if (download.contentLength !== undefined && download.contentLength !== input.bytes) {
      await download.body.cancel().catch(() => {});
      return finish('checksum-mismatch');
    }
    let bytes = 0;
    const check = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        bytes += chunk.length;
        if (bytes > input.bytes) return done(new DomainError('validation_failed', 413));
        hash.update(chunk);
        done(null, chunk);
      },
    });
    try {
      await pipeline(
        Readable.fromWeb(download.body as Parameters<typeof Readable.fromWeb>[0]),
        check,
        createWriteStream(archive, { flags: 'wx', mode: 0o600 }),
        { signal: input.signal },
      );
    } catch (error) {
      if (error instanceof DomainError && error.status === 413) return finish('checksum-mismatch');
      throw error;
    }
    if (bytes !== input.bytes || hash.digest('hex') !== match[2].toLowerCase())
      return finish('checksum-mismatch');
    if (!(await prefix(archive, 3)).equals(Buffer.from([0x1f, 0x8b, 8])))
      return finish('unsupported-format');
    await input.authorize();
    await mkdir(restored, { mode: 0o700 });
    let files: Awaited<ReturnType<typeof stageFileArchive>>;
    try {
      files = await stageFileArchive(archive, 'tar.gz', restored, input.signal, input.diskPolicy);
    } catch (error) {
      input.signal.throwIfAborted();
      if (error instanceof DomainError && error.details?.contentReason === 'stage_disk_capacity')
        throw new DomainError('resources_unavailable');
      if (error instanceof DomainError && error.code === 'validation_failed') {
        return finish(
          error.status === 413 || error.details?.fileReason === 'archive_budget'
            ? 'limit-exceeded'
            : 'invalid-archive',
        );
      }
      throw error;
    }
    const groups = new Map<string, { files: number; bytes: number }>();
    let lockVerified = input.point.lockedMods === null;
    let recheck = Date.now();
    for (const file of files) {
      input.signal.throwIfAborted();
      if (Date.now() >= recheck) {
        await input.authorize();
        recheck = Date.now() + 1000;
      }
      if (file.directory) continue;
      const nativeSettings =
        dirname(file.path) === satisfactorySaveDirectory &&
        isSatisfactoryServerSettings(basename(file.path));
      if (
        !preset.paths.some((path) => file.path.startsWith(path + '/')) &&
        !(preset.id === 'settings' && nativeSettings)
      )
        return finish('inventory-mismatch');
      const group = satisfactoryRecoveryGroup(file.path),
        total = groups.get(group) ?? { files: 0, bytes: 0 };
      total.files++;
      total.bytes += file.size;
      groups.set(group, total);
      report.files++;
      report.bytes += file.size;
      if (
        file.path === 'FactoryGame/Mods/nick_hosting-lock.json' &&
        input.point.lockedMods !== null
      ) {
        if (file.size > 1024 * 1024) return finish('inventory-mismatch');
        const raw = await prefix(file.local, file.size);
        let document: unknown;
        try {
          document = JSON.parse(raw.toString('utf8'));
        } catch {
          return finish('inventory-mismatch');
        }
        const parsed = satisfactoryModLockSchema.safeParse(document);
        lockVerified =
          parsed.success &&
          Object.keys(parsed.data.mods).length === input.point.lockedMods.length &&
          input.point.lockedMods.every(
            (mod) => parsed.data.mods[mod.reference]?.version === mod.version,
          );
        if (!lockVerified) return finish('inventory-mismatch');
      }
      if (
        dirname(file.path) === satisfactoryServerSaves &&
        /\.sav$/i.test(file.path) &&
        !isSatisfactoryServerSettings(basename(file.path))
      ) {
        try {
          parseSaveHeader(await prefix(file.local, Math.min(file.size, saveHeaderReadLimit)));
          report.checkedHeaders++;
        } catch (error) {
          if (error instanceof Error && error.message === 'unsupported_save_header')
            report.unsupportedHeaders++;
          else if (
            (error instanceof Error && error.message === 'invalid_save_header') ||
            error instanceof TypeError ||
            error instanceof RangeError
          )
            return finish('invalid-save');
          else throw error;
        }
      }
    }
    if (
      !lockVerified ||
      groups.size !== input.point.groups.length ||
      input.point.groups.some(
        (g) => groups.get(g.id)?.files !== g.files || groups.get(g.id)?.bytes !== g.bytes,
      )
    )
      return finish('inventory-mismatch');
    return finish(report.unsupportedHeaders ? 'incomplete' : 'verified');
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
