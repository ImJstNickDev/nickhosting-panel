import { createHash, randomUUID } from 'node:crypto';
import { DomainError } from '@nickhosting/core';
import {
  isUploadNotDispatched,
  isUploadNotPublished,
  PterodactylError,
} from '@nickhosting/pterodactyl-adapter';
import { blueprintSessionDirectory } from '../../../games/satisfactory/src/blueprints.js';
import type { BlueprintCommand } from './satisfactory-blueprints-command.js';

// A provider acknowledgement does not uniquely identify a move. Its two sides
// and the expected bytes are checked before either resuming or undoing it.
type Step = 'pending' | 'sent' | 'done';
export type BlueprintJournal = {
  state: 'running' | 'reverting' | 'committed' | 'completed' | 'reverted';
  paths: string[];
  members: Member[];
};
type Member = {
  source: string;
  target?: string;
  stage?: string;
  retired: string;
  size: number;
  sha256: string;
  upload: Step;
  publish: Step;
  retire: Step;
  undoPublish: Step;
  undoRetire: Step;
  cleanup: Step;
};
export interface BlueprintFiles {
  guard?: (paths: string[]) => Promise<void>;
  fingerprint(path: string, size: number): Promise<string | null>;
  copy(
    source: string,
    stage: string,
    size: number,
    sha256: string,
    beforeSend: () => Promise<void>,
  ): Promise<void>;
  move(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
}
export const fingerprint = (value: string) => createHash('sha256').update(value).digest('hex');
const conflict = () => new DomainError('conflict');
const uncertain = () => new DomainError('operation_uncertain');

export function blueprintCommandPaths(input: BlueprintCommand) {
  const root = blueprintSessionDirectory(input.session);
  const destination =
    input.action === 'copy' ? blueprintSessionDirectory(input.destinationSession) : root;
  if (!root || !destination) throw new DomainError('validation_failed');
  const targetStem = input.action === 'delete' ? undefined : (input.destinationName ?? input.name);
  return input.observed.map(({ name }) => ({
    source: `${root}/${name}`,
    target:
      targetStem === undefined
        ? undefined
        : `${destination}/${targetStem}${name.slice(input.name.length)}`,
  }));
}
export function blueprintLogicalKeys(input: BlueprintCommand) {
  const source = `${blueprintSessionDirectory(input.session)}/${input.name}`.toLowerCase();
  if (input.action === 'delete') return [source];
  return [
    source,
    `${blueprintSessionDirectory(input.action === 'copy' ? input.destinationSession : input.session)}/${input.destinationName ?? input.name}`.toLowerCase(),
  ];
}
export async function planBlueprintOperation(input: BlueprintCommand, files: BlueprintFiles) {
  const members: Member[] = [];
  for (const [i, { source, target }] of blueprintCommandPaths(input).entries()) {
    const item = input.observed[i];
    if (!item) throw conflict();
    const sha256 = await files.fingerprint(source, item.size);
    if (!sha256 || !/^[0-9a-f]{64}$/.test(sha256)) throw conflict();
    if (target && (await files.fingerprint(target, item.size)) !== null)
      throw new DomainError('file_exists');
    const reserve = (path: string) =>
      `${path.substring(0, path.lastIndexOf('/') + 1)}.nh-blueprint-${randomUUID()}.pending`;
    members.push({
      source,
      target,
      stage: target ? reserve(target) : undefined,
      retired: reserve(source),
      size: item.size,
      sha256,
      upload: 'pending',
      publish: 'pending',
      retire: 'pending',
      undoPublish: 'pending',
      undoRetire: 'pending',
      cleanup: 'pending',
    });
  }
  return {
    state: 'running',
    paths: blueprintLogicalKeys(input),
    members,
  } satisfies BlueprintJournal;
}

export async function runBlueprintOperation(
  journal: BlueprintJournal,
  action: BlueprintCommand['action'],
  files: BlueprintFiles,
  save: () => Promise<void>,
  verifySet: (stage: 'publish' | 'retire' | 'committed') => Promise<void>,
) {
  if (journal.state === 'completed') return;
  if (journal.state === 'reverted') throw conflict();
  type MoveKey = 'publish' | 'retire' | 'undoPublish' | 'undoRetire';
  const probe = (m: Member, path: string) => files.fingerprint(path, m.size);
  // Mark the intent durably before I/O. Once sent, only positive readback may
  // advance this transition. In particular never dispatch an in-flight call twice.
  async function move(m: Member, key: MoveKey, from: string, to: string) {
    if (m[key] === 'done') return;
    let source = await probe(m, from),
      dest = await probe(m, to);
    if (m[key] === 'pending') {
      if (source !== m.sha256 || dest !== null) throw conflict();
      await files.guard?.([from, to]);
      m[key] = 'sent';
      await save();
      try {
        await files.move(from, to);
      } catch (error) {
        if (error instanceof PterodactylError && error.outcome === 'rejected') {
          m[key] = 'pending';
          await save();
          throw conflict();
        }
        // If the request did reach the provider, only observation proves success.
      }
      source = await probe(m, from);
      dest = await probe(m, to);
    }
    if (source !== null || dest !== m.sha256) throw uncertain();
    m[key] = 'done';
    await save();
  }
  async function upload(m: Member) {
    if (!m.stage || m.upload === 'done') return;
    if (m.upload === 'pending') {
      if ((await probe(m, m.source)) !== m.sha256 || (await probe(m, m.stage)) !== null)
        throw conflict();
      try {
        await files.copy(m.source, m.stage, m.size, m.sha256, async () => {
          m.upload = 'sent';
          await save();
        });
      } catch (error) {
        if (m.upload === 'pending' || isUploadNotDispatched(error) || isUploadNotPublished(error)) {
          m.upload = 'pending';
          await save();
          throw conflict();
        }
        // Lost acknowledgement: confirm the unique staged bytes before publishing.
      }
    }
    if ((await probe(m, m.stage)) !== m.sha256) throw uncertain();
    m.upload = 'done';
    await save();
  }
  async function clean(m: Member, path: string) {
    if (m.cleanup === 'done') return;
    if (m.cleanup === 'pending') {
      if ((await probe(m, path)) !== m.sha256) throw uncertain();
      await files.guard?.([path]);
      m.cleanup = 'sent';
      await save();
      try {
        await files.remove(path);
      } catch {
        /* absence is required */
      }
    }
    if ((await probe(m, path)) !== null) throw uncertain();
    m.cleanup = 'done';
    await save();
  }
  if (journal.state === 'running') {
    try {
      if (action !== 'delete') {
        await verifySet('publish');
        for (const m of journal.members) await upload(m);
        for (const m of journal.members) {
          if (!m.stage || !m.target) throw uncertain();
          await move(m, 'publish', m.stage, m.target);
        }
        // Both actual public bytes, not just filenames or a 204, must match
        // before retiring any originals during rename.
        for (const m of journal.members)
          if (!m.target || (await probe(m, m.target)) !== m.sha256) throw conflict();
      }
      if (action !== 'copy') {
        await verifySet('retire');
        for (const m of journal.members) await move(m, 'retire', m.source, m.retired);
        for (const m of journal.members)
          if ((await probe(m, m.retired)) !== m.sha256 || (await probe(m, m.source)) !== null)
            throw conflict();
      }
      await verifySet('committed');
      journal.state = 'committed';
      await save();
    } catch (error) {
      if (!(error instanceof DomainError) || !['file_exists', 'conflict'].includes(error.code))
        throw uncertain();
      if (
        journal.members.some(
          (m) => m.upload === 'sent' || m.publish === 'sent' || m.retire === 'sent',
        )
      )
        throw uncertain();
      journal.state = 'reverting';
      await save();
    }
  }
  if (journal.state === 'reverting') {
    try {
      for (const m of [...journal.members].reverse()) {
        if (m.retire === 'done') await move(m, 'undoRetire', m.retired, m.source);
        if (m.publish === 'done' && m.target && m.stage)
          await move(m, 'undoPublish', m.target, m.stage);
      }
      for (const m of journal.members) if (m.stage && m.upload === 'done') await clean(m, m.stage);
      journal.state = 'reverted';
      await save();
    } catch {
      throw uncertain();
    }
    throw conflict();
  }
  try {
    if (action !== 'copy') for (const m of journal.members) await clean(m, m.retired);
    journal.state = 'completed';
    await save();
  } catch {
    throw uncertain();
  }
}
