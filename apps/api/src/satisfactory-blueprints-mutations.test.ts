import { randomUUID } from 'node:crypto';
import { DomainError } from '@nickhosting/core';
import { describe, expect, it, vi } from 'vitest';
import { parseBlueprintCommand } from './satisfactory-blueprints-command.js';
import {
  type BlueprintFiles,
  type BlueprintJournal,
  blueprintCommandPaths,
  fingerprint,
  planBlueprintOperation,
  runBlueprintOperation,
} from './satisfactory-blueprints-mutations.js';

async function fixture(action: 'copy' | 'rename' | 'delete', pair = true) {
  const observed = (pair ? ['Mill.sbp', 'Mill.sbpcfg'] : ['Mill.sbp']).map((name, i) => ({
    name,
    size: i + 1,
    modified_at: '2026-11-30T00:00:00Z',
  }));
  const input = parseBlueprintCommand({
    action,
    operationId: randomUUID(),
    session: 'Grass',
    name: 'Mill',
    observed,
    ...(action === 'rename'
      ? { destinationName: 'Steel' }
      : action === 'copy'
        ? { destinationSession: 'Desert' }
        : {}),
  });
  const objects = new Map(
    blueprintCommandPaths(input).map(({ source }, i) => [source, 'x'.repeat(i + 1)]),
  );
  const files: BlueprintFiles = {
    async fingerprint(path, size) {
      const value = objects.get(path);
      return value === undefined ? null : value.length === size ? fingerprint(value) : 'changed';
    },
    async copy(source, to, _size, _hash, send) {
      await send();
      const value = objects.get(source);
      if (!value || objects.has(to)) throw new Error();
      objects.set(to, value);
    },
    async move(from, to) {
      const value = objects.get(from);
      if (value === undefined || objects.has(to)) throw new Error();
      objects.delete(from);
      objects.set(to, value);
    },
    async remove(path) {
      objects.delete(path);
    },
  };
  const journal: BlueprintJournal = await planBlueprintOperation(input, files);
  let persisted = structuredClone(journal);
  const save = async () => {
    persisted = structuredClone(journal);
  };
  return {
    input,
    objects,
    files,
    journal,
    save,
    persisted: () => structuredClone(persisted),
    run: (verify: (stage: 'publish' | 'retire' | 'committed') => Promise<void> = async () => {}) =>
      runBlueprintOperation(journal, action, files, save, verify),
  };
}
describe('durable blueprint operations', () => {
  it.each(['copy', 'rename', 'delete'] as const)(
    'handles %s with and without a companion; retries do no work',
    async (action) => {
      for (const pair of [true, false]) {
        const f = await fixture(action, pair);
        await f.run();
        expect(f.journal.state).toBe('completed');
        for (const [i, m] of f.journal.members.entries()) {
          expect(f.objects.get(m.source)).toBe(action === 'copy' ? 'x'.repeat(i + 1) : undefined);
          if (m.target) expect(f.objects.get(m.target)).toBe('x'.repeat(i + 1));
        }
        expect([...f.objects.keys()].some((key) => key.endsWith('.pending'))).toBe(false);
        const read = vi.spyOn(f.files, 'fingerprint');
        await f.run();
        expect(read).not.toHaveBeenCalled();
      }
    },
  );
  it('reconciles persisted intent after process loss without reissuing a destructive move', async () => {
    const f = await fixture('delete');
    const m = f.journal.members[0]!;
    const originalMove = f.files.move;
    m.retire = 'sent';
    await f.save();
    await originalMove(m.source, m.retired);
    const snapshot = f.persisted();
    const spy = vi.spyOn(f.files, 'move');
    await runBlueprintOperation(
      snapshot,
      'delete',
      f.files,
      async () => {},
      async () => {},
    );
    expect(snapshot.state).toBe('completed');
    expect(spy).not.toHaveBeenCalledWith(m.source, m.retired);
  });
  it('never retries a sent move that has neither a receipt nor conclusive postconditions', async () => {
    const f = await fixture('rename');
    const m = f.journal.members[0]!;
    const realMove = f.files.move;
    f.files.move = vi.fn(async (from, to) => {
      if (to === m.target) throw Error('timeout');
      await realMove(from, to);
    });
    await expect(f.run()).rejects.toMatchObject({ code: 'operation_uncertain' });
    await expect(f.run()).rejects.toMatchObject({ code: 'operation_uncertain' });
    expect(vi.mocked(f.files.move).mock.calls.filter(([, to]) => to === m.target)).toHaveLength(1);
    expect(f.objects.has(m.source)).toBe(true);
  });
  it('rolls back the first publication if a second target appears, keeping competing bytes', async () => {
    const f = await fixture('copy');
    const [first, second] = f.journal.members;
    if (!first?.target || !second?.target) throw Error();
    const a = first.target,
      b = second.target,
      realMove = f.files.move;
    f.files.move = async (from, to) => {
      await realMove(from, to);
      if (to === a) f.objects.set(b, 'foreign');
    };
    await expect(f.run()).rejects.toMatchObject({ code: 'conflict' });
    expect(f.journal.state).toBe('reverted');
    expect(f.objects.has(a)).toBe(false);
    expect(f.objects.get(b)).toBe('foreign');
    expect(f.objects.has(first.source) && f.objects.has(second.source)).toBe(true);
    expect([...f.objects.keys()].some((key) => key.endsWith('.pending'))).toBe(false);
  });
  it('keeps a changed public target during compensation and preserves the original pair', async () => {
    const f = await fixture('rename');
    const a = f.journal.members[0]!,
      b = f.journal.members[1]!;
    const real = f.files.move;
    f.files.move = async (from, to) => {
      await real(from, to);
      if (to === a.target) {
        f.objects.set(a.target!, 'edited');
        f.objects.set(b.target!, 'third-party');
      }
    };
    await expect(f.run()).rejects.toMatchObject({ code: 'operation_uncertain' });
    expect(f.objects.get(a.target!)).toBe('edited');
    expect(f.objects.get(b.target!)).toBe('third-party');
    expect(f.objects.has(a.source) && f.objects.has(b.source)).toBe(true);
  });
  it('puts back the first retained source if a second source changes before retirement', async () => {
    const f = await fixture('delete');
    const a = f.journal.members[0]!,
      b = f.journal.members[1]!;
    const real = f.files.move;
    f.files.move = async (from, to) => {
      await real(from, to);
      if (to === a.retired) f.objects.set(b.source, 'new');
    };
    await expect(f.run()).rejects.toMatchObject({ code: 'conflict' });
    expect(f.objects.get(a.source)).toBe('x');
    expect(f.objects.get(b.source)).toBe('new');
  });
  it('rejects edited source metadata, missing layout or arbitrary observed siblings', async () => {
    const f = await fixture('delete');
    for (const name of ['Mill.sbpcfg', '../Mill.sbp', 'Else.sbp'])
      expect(() =>
        parseBlueprintCommand({ ...f.input, observed: [{ ...f.input.observed[0], name }] }),
      ).toThrow(DomainError);
    f.files.fingerprint = async () => 'changed';
    await expect(planBlueprintOperation(f.input, f.files)).rejects.toMatchObject({
      code: 'conflict',
    });
  });
});
