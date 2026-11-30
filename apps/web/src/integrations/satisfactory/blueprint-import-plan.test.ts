import { expect, it } from 'vitest';
import { planBlueprintImport } from './blueprint-import-plan.js';

const files = (...names: string[]) => names.map((name) => ({ name }));
it('renames both members without touching originals or overwriting another file', () => {
  const selected = files('Mall.sbp', 'Mall.SBPCFG', 'Tower.sbp', 'notes.txt');
  const plan = planBlueprintImport(
    selected,
    files('mall.sbpcfg'),
    new Map([['Mall', 'Mall north']]),
  );
  expect(plan.ignored).toEqual(['notes.txt']);
  expect(plan.rows.map((r) => r.status)).toEqual(['ready', 'ready']);
  expect(plan.rows[0]?.files.map((f) => f.name)).toEqual(['Mall north.sbp', 'Mall north.SBPCFG']);
  expect(plan.rows[0]?.files[0]?.file).toBe(selected[0]);
  expect(planBlueprintImport(selected, files('Mall.sbpcfg'), new Map()).rows[0]?.status).toBe(
    'occupied',
  );
});
it('previews ambiguous local groups, colliding destinations, unsafe names and config-only entries', () => {
  const selected = files(
    'Hub.sbp',
    'Hub.SBP',
    'Hub.sbpcfg',
    'Mall.sbp',
    'MALL.sbp',
    'A.sbpcfg',
    'B.sbp',
  );
  const plan = planBlueprintImport(selected, [], new Map([['B', '../outside']]));
  expect(plan.rows.map((r) => r.status)).toEqual([
    'duplicate',
    'duplicate',
    'duplicate',
    'configurationOnly',
    'invalidName',
  ]);
});
