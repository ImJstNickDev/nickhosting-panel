import { blueprintFileName } from '@nickhosting/satisfactory/ui';

export const blueprintImportFileLimit = 500;

type SelectedFile = { name: string };
type Row<T extends SelectedFile> = {
  source: string;
  target: string;
  files: { file: T; name: string }[];
  status: 'ready' | 'configurationOnly' | 'duplicate' | 'invalidName' | 'occupied';
};
export function planBlueprintImport<T extends SelectedFile>(
  files: readonly T[],
  existing: readonly SelectedFile[],
  names: ReadonlyMap<string, string>,
) {
  const groups = new Map<string, T[]>(),
    ignored: string[] = [];
  for (const file of files) {
    const member = blueprintFileName(file.name);
    if (!member) {
      ignored.push(file.name);
      continue;
    }
    const group = groups.get(member.name) ?? [];
    group.push(file);
    groups.set(member.name, group);
  }
  const occupied = new Set(
    existing.map((file) => blueprintFileName(file.name)?.name.toLowerCase()),
  );
  const destinations = new Map<string, number>();
  for (const source of groups.keys()) {
    const target = (names.get(source) ?? source).toLowerCase();
    destinations.set(target, (destinations.get(target) ?? 0) + 1);
  }
  const rows: Row<T>[] = [];
  for (const [source, members] of groups) {
    const target = names.get(source) ?? source;
    const entries = members.map((file) => ({
      file,
      name: target + file.name.slice(source.length),
    }));
    const layouts = members.filter(
      (file) => blueprintFileName(file.name)?.kind === 'blueprint',
    ).length;
    let status: Row<T>['status'] = 'ready';
    if (entries.some((entry) => blueprintFileName(entry.name)?.name !== target))
      status = 'invalidName';
    else if (layouts === 0) status = 'configurationOnly';
    else if (layouts > 1 || members.length > 2 || (destinations.get(target.toLowerCase()) ?? 0) > 1)
      status = 'duplicate';
    else if (occupied.has(target.toLowerCase())) status = 'occupied';
    rows.push({ source, target, files: entries, status });
  }
  return { rows, ignored };
}
