import { satisfactorySaveDirectory } from './world-paths.js';

export const satisfactoryBlueprintDirectory = `${satisfactorySaveDirectory}/blueprints`;

function isComponent(name: string) {
  return (
    !!name &&
    name !== '.' &&
    name !== '..' &&
    name.trim() === name &&
    !/[\\/:%\p{Cc}\p{Cs}]/u.test(name) &&
    new TextEncoder().encode(name).length <= 255
  );
}

export function blueprintSessionDirectory(name: string) {
  return isComponent(name) ? `${satisfactoryBlueprintDirectory}/${name}` : undefined;
}

export function blueprintFileName(filename: string) {
  if (!isComponent(filename)) return undefined;
  const match = /^(.+)\.(sbp|sbpcfg)$/iu.exec(filename);
  if (!match?.[1]) return undefined;
  return {
    name: match[1],
    kind: match[2]?.toLowerCase() === 'sbp' ? ('blueprint' as const) : ('config' as const),
  };
}

/** Linux treats basename case and Unicode normalization as significant. Never guess a companion. */
export function pairBlueprintFiles<
  T extends { name: string; is_file: boolean; is_symlink: boolean },
>(files: readonly T[]) {
  type Pair = { name: string; blueprint?: T; config?: T; ambiguous: boolean; files: T[] };
  const groups = new Map<string, Pair>();
  for (const file of files) {
    const parsed = blueprintFileName(file.name);
    if (!parsed) continue;
    const group: Pair = groups.get(parsed.name) ?? {
      name: parsed.name,
      ambiguous: false,
      files: [],
    };
    groups.set(parsed.name, group);
    if (!file.is_file || file.is_symlink) {
      group.ambiguous = true;
      continue;
    }
    group.files.push(file);
    if (group[parsed.kind]) group.ambiguous = true;
    else group[parsed.kind] = file;
  }
  return [...groups.values()]
    .filter((group) => group.files.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
}
