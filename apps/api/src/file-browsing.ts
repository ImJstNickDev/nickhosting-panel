import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import {
  type AuthContext,
  DomainError,
  decodeEditableText,
  FILE_EDITOR_MAX_BYTES,
  fileEditorAvailability,
} from '@nickhosting/core';
import { recordAudit } from '@nickhosting/database';
import {
  type PterodactylAdapter,
  PterodactylError,
  relativePath,
  type ServerFile,
} from '@nickhosting/pterodactyl-adapter';
import { createUploadTiming, type ManagementRuntime } from '@nickhosting/server-management';
import type { Hono } from 'hono';
import { ZipFile } from 'yazl';
import { z } from 'zod';
import type { Variables } from './app.js';
import { fileAttachment } from './file-disposition.js';
import type { ServerRouteOptions } from './servers.js';

export const editorMaxBytes = FILE_EDITOR_MAX_BYTES;
function requireEditableFile(file: Parameters<typeof fileEditorAvailability>[0]) {
  const availability = fileEditorAvailability(file);
  if (availability === 'too_large') throw new DomainError('validation_failed', 413);
  if (availability !== 'text') throw new DomainError('file_not_editable');
}
export function fileRevision(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}
function path(value: string, root = false) {
  return relativePath(value, root).slice(1);
}
const join = (...parts: string[]) => parts.filter(Boolean).join('/');
/** Check every component; the provider still owns the filesystem sandbox. */
export async function inspectFilePath(
  adapter: Pick<PterodactylAdapter, 'listFiles'>,
  id: string,
  value: string,
) {
  const parts = path(value).split('/');
  let directory = '';
  let entry: ServerFile | undefined;
  for (let index = 0; index < parts.length; index++) {
    entry = (await adapter.listFiles(id, directory)).find((file) => file.name === parts[index]);
    if (!entry) {
      if (index === parts.length - 1) return undefined;
      throw new DomainError('not_found');
    }
    if (entry.is_symlink || (index < parts.length - 1 && entry.is_file))
      throw new DomainError('forbidden');
    directory = join(directory, parts[index] ?? '');
  }
  return entry;
}
export interface ArchiveEntry {
  path: string;
  name: string;
  file: ServerFile;
}
/** A domain selection resolves names against the same directory snapshot used for the archive. */
type ArchiveNames = string[] | ((listing: readonly ServerFile[]) => string[]);

export async function collectArchiveEntries(
  adapter: PterodactylAdapter,
  id: string,
  root: string,
  names: ArchiveNames,
  authorize: () => Promise<void>,
  signal?: AbortSignal,
): Promise<ArchiveEntry[]> {
  root = path(root, true);
  if (root) {
    const folder = await inspectFilePath(adapter, id, root);
    if (!folder || folder.is_file) throw new DomainError('not_found');
  }
  const entries: ArchiveEntry[] = [];
  const seen = new Set<string>();
  const visit = async (directory: string, selection?: ArchiveNames, depth = 0): Promise<void> => {
    if (signal?.aborted) throw new DomainError('integration_unavailable');
    if (depth > 64) throw new DomainError('validation_failed');
    await authorize();
    const listing = await adapter.listFiles(id, directory);
    const selected = typeof selection === 'function' ? selection(listing) : selection;
    const files = selected
      ? selected.map((name) => {
          if (path(name).includes('/')) throw new DomainError('validation_failed');
          const found = listing.find((entry) => entry.name === name);
          if (!found) throw new DomainError('not_found');
          return found;
        })
      : listing;
    for (const file of files) {
      const safe = path(file.name);
      if (safe.includes('/') || file.is_symlink) throw new DomainError('forbidden');
      const source = join(directory, safe);
      const name = root ? source.slice(root.length + 1) : source;
      if (seen.has(name)) throw new DomainError('validation_failed');
      seen.add(name);
      if (entries.length >= 10000) throw new DomainError('validation_failed', 413);
      entries.push({ path: source, name, file });
      if (!file.is_file) await visit(source, undefined, depth + 1);
    }
  };
  await visit(root, names);
  return entries;
}
/** Lazy upstream streams: one file at a time, ZIP64 and backpressure, no whole-body buffer. */
export function streamFileZip<T extends { name: string; file: { is_file: boolean; size: number } }>(
  entries: T[],
  open: (entry: T, signal: AbortSignal) => Promise<ReadableStream<Uint8Array>>,
  signal?: AbortSignal,
): ReadableStream<Uint8Array> {
  const zip = new ZipFile();
  const output = zip.outputStream as Readable;
  const controller = new AbortController();
  let active: Readable | undefined;
  const abort = () => {
    controller.abort();
    active?.destroy();
    output.destroy();
  };
  const cleanup = () => {
    signal?.removeEventListener('abort', abort);
    controller.abort();
    active?.destroy();
  };
  signal?.addEventListener('abort', abort, { once: true });
  output.once('close', cleanup);
  zip.on('error', () => {
    output.destroy(new Error('archive_stream_failed'));
  });
  for (const entry of entries) {
    if (!entry.file.is_file) {
      zip.addEmptyDirectory(entry.name);
      continue;
    }
    zip.addReadStreamLazy(entry.name, { size: entry.file.size, compress: false }, (done) => {
      if (controller.signal.aborted) {
        done(new Error('archive_cancelled'), Readable.from([]));
        return;
      }
      void open(entry, controller.signal).then(
        (body) => {
          if (controller.signal.aborted) {
            void body.cancel();
            done(new Error('archive_cancelled'), Readable.from([]));
            return;
          }
          active = Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]);
          done(null, active);
        },
        () => done(new Error('archive_source_failed'), Readable.from([])),
      );
    });
  }
  zip.end();
  if (signal?.aborted) abort();
  return Readable.toWeb(output) as ReadableStream<Uint8Array>;
}

export function registerFileBrowsingRoutes(
  app: Hono<{ Variables: Variables }>,
  options: ServerRouteOptions,
) {
  const { principal, management } = options;
  app.get('/v1/servers/:id/files/editor', async (c) => {
    const trace = options.logger?.isEnabled('debug') ?? false;
    const timing = createUploadTiming(trace);
    const started = trace ? performance.now() : 0;
    let outcome = 'failed';
    let bytesRead: number | undefined;
    try {
      const context = await timing.measure('editor.principal', () => principal(c));
      const service = await timing.measure('editor.management', management);
      const target = path(c.req.query('path') ?? '');
      const result = await timing.measure('editor.access', () =>
        service.fileReadAccess(
          context,
          c.req.param('id'),
          async (id) => {
            // Wings performs path containment at open time. Do not relist every
            // ancestor as an existence check: the contents request is authoritative.
            requireEditableFile({ name: target.split('/').at(-1) ?? '' });
            let bytes: Uint8Array;
            try {
              bytes = await timing.measure('editor.readContent', () =>
                service.adapter.readFileForEditor(
                  id,
                  target,
                  editorMaxBytes,
                  trace ? timing : undefined,
                ),
              );
            } catch (error) {
              if (error instanceof PterodactylError && error.reason === 'not_found')
                throw new DomainError('not_found', 404);
              throw error;
            }
            bytesRead = bytes.byteLength;
            const content = timing.measureSync('editor.decode', () => decodeEditableText(bytes));
            const revision = timing.measureSync('editor.revision', () => fileRevision(bytes));
            return { content, revision };
          },
          trace ? timing : undefined,
        ),
      );
      c.header('Cache-Control', 'no-store');
      const response = timing.measureSync('editor.serialize', () => c.json(result));
      outcome = 'succeeded';
      return response;
    } finally {
      if (trace) {
        try {
          options.logger?.log('debug', 'server.file_editor_open', {
            requestId: c.get('requestId'),
            serverId: c.req.param('id'),
            outcome,
            bytes: bytesRead,
            durationMs: Math.round((performance.now() - started) * 1000) / 1000,
            phases: timing.snapshot(),
          });
        } catch {
          // Diagnostics must not replace the file response or its original error.
        }
      }
    }
  });
  app.put('/v1/servers/:id/files/editor', async (c) => {
    const context = await principal(c),
      service = await management();
    if (!c.req.header('content-type')?.startsWith('application/json'))
      throw new DomainError('validation_failed');
    const result = z
      .object({
        path: z.string(),
        content: z.string().max(editorMaxBytes),
        expectedRevision: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .nullable(),
      })
      .strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!result.success) throw new DomainError('validation_failed');
    const input = result.data,
      target = path(input.path);
    if (Buffer.byteLength(input.content) > editorMaxBytes)
      throw new DomainError('validation_failed', 413);
    const revision = await service.access(
      context,
      c.req.param('id'),
      true,
      async (id, connection, current) => {
        // Both game-specific and generic guards inspect the same preflight directory
        // observations. Scope them to this authorized request, before any write.
        const directories = new Map<string, Promise<ServerFile[]>>();
        const listFiles = (directory: string) => {
          let listing = directories.get(directory);
          if (!listing) {
            listing = service.adapter.listFiles(id, directory);
            directories.set(directory, listing);
          }
          return listing;
        };
        await service.assertFileMutation(c.req.param('id'), [target], connection, {
          providerIdentifier: id,
          listFiles,
        });
        // Creation cannot bypass the same binary-type policy used for existing files.
        requireEditableFile({ name: target });
        const submitted = Buffer.from(input.content);
        if (decodeEditableText(submitted) !== input.content)
          throw new DomainError('file_not_editable');
        const metadata = {
          serverId: c.req.param('id'),
          operationId: randomUUID(),
          source: 'panel',
          action: 'edit',
          path: target,
          count: 1,
        };
        await recordAudit(connection, current, 'server.files.requested', {
          ...metadata,
          outcome: 'requested',
        });
        let dispatched = false;
        try {
          const entry = await inspectFilePath(
            { listFiles: (_id, directory = '') => listFiles(directory) },
            id,
            target,
          );
          if (entry && !entry.is_file) throw new DomainError('conflict');
          if (entry) requireEditableFile(entry);
          let before: string | null = null;
          if (entry) {
            const previous = await service.adapter.readFile(id, target, editorMaxBytes);
            // A binary file renamed to .txt remains non-editable, even with a matching revision.
            decodeEditableText(previous);
            before = fileRevision(previous);
          }
          if (before !== input.expectedRevision) throw new DomainError('conflict');

          // NickHosting writes serialize through access(); Wings offers no external atomic CAS.
          await service.authorizeTransfer(current, c.req.param('id'), true, connection);
          dispatched = true;
          await service.adapter.writeFile(id, target, input.content);
          await service.authorizeTransfer(current, c.req.param('id'), true, connection);
          const expected = fileRevision(Buffer.from(input.content));
          const actual = fileRevision(await service.adapter.readFile(id, target, editorMaxBytes));
          if (actual !== expected) throw new DomainError('conflict');
          await recordAudit(connection, current, 'server.files.completed', {
            ...metadata,
            outcome: 'succeeded',
            completed: 1,
          });
          return expected;
        } catch (error) {
          await recordAudit(connection, current, 'server.files.incomplete', {
            ...metadata,
            outcome: dispatched ? 'uncertain' : 'failed',
            completed: 0,
          });
          throw error;
        }
      },
    );
    return c.json({ revision });
  });
  app.on(['GET', 'POST'], '/v1/servers/:id/files/archive', async (c) => {
    const requestedAt = new Date();
    const context = await principal(c),
      service = await management(),
      serverId = c.req.param('id');
    let root = c.req.query('root') ?? '';
    let selected = c.req.query('files') ?? 'null';
    if (c.req.method === 'POST') {
      if (
        c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() !==
        'application/x-www-form-urlencoded'
      )
        throw new DomainError('validation_failed');
      // The shared request middleware bounds this small manifest before parsing.
      const fields = new URLSearchParams(await c.req.text());
      if (
        fields.getAll('files').length !== 1 ||
        fields.getAll('root').length > 1 ||
        [...fields.keys()].some((key) => key !== 'files' && key !== 'root')
      )
        throw new DomainError('validation_failed');
      root = fields.get('root') ?? '';
      selected = fields.get('files') ?? 'null';
    }
    let raw: unknown;
    try {
      raw = JSON.parse(selected);
    } catch {
      throw new DomainError('validation_failed');
    }
    const parsed = z.array(z.string().min(1).max(255)).min(1).max(10000).safeParse(raw);
    if (!parsed.success) throw new DomainError('validation_failed');
    return downloadServerArchive(service, context, serverId, {
      root,
      requestedAt,
      files: parsed.data,
      signal: c.req.raw.signal,
    });
  });
}

export async function openArchiveFile(
  adapter: PterodactylAdapter,
  id: string,
  entry: ArchiveEntry,
  authorize: () => Promise<void>,
  signal: AbortSignal,
) {
  await authorize();
  const current = await inspectFilePath(adapter, id, entry.path);
  if (
    !current?.is_file ||
    current.size !== entry.file.size ||
    current.modified_at !== entry.file.modified_at
  )
    throw new DomainError('conflict');
  return (
    await adapter.downloadFile(id, entry.path, {
      signal,
      authorize,
      maxBytes: entry.file.size,
    })
  ).body;
}

/** Shared archive transport. Domain callers supply a fixed validated selection and
 * their own capability; request data can never choose an authorization key. */
export async function downloadServerArchive(
  service: ManagementRuntime,
  context: AuthContext,
  serverId: string,
  selection: {
    root: string;
    requestedAt?: Date;
    files: ArchiveNames;
    filename?: string;
    signal?: AbortSignal;
    permission?: string;
    validate?: Parameters<ManagementRuntime['access']>[3];
  },
) {
  const permission = selection.permission ?? 'files.read';
  const requestedAt = selection.requestedAt ?? new Date();
  const { id, server, entries } = await service.access(
    context,
    serverId,
    false,
    async (id, connection, current, server) => {
      await selection.validate?.(id, connection, current, server);
      return {
        id,
        server,
        entries: await collectArchiveEntries(
          service.adapter,
          id,
          selection.root,
          selection.files,
          () =>
            service.authorizeTransfer(
              current,
              serverId,
              false,
              connection,
              undefined,
              server,
              false,
              permission,
            ),
          selection.signal,
        ),
      };
    },
    undefined,
    permission,
  );
  const authorize = () =>
    service.authorizeTransfer(
      context,
      serverId,
      false,
      undefined,
      undefined,
      server,
      false,
      permission,
    );
  const name =
    server.name
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 100)
      .replace(/-+$/g, '') || 'server';
  const timestamp = requestedAt.toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '_');
  const filename = `nhpanel-${name}-${timestamp}.zip`;
  const stream = streamFileZip(
    entries,
    async (entry, signal) => {
      return openArchiveFile(service.adapter, id, entry, authorize, signal);
    },
    selection.signal,
  );
  return new Response(stream, {
    headers: {
      'content-type': 'application/zip',
      'content-disposition': selection.filename
        ? fileAttachment(selection.filename)
        : `attachment; filename="${filename}"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
