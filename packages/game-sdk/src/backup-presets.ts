import type { GameBackupPolicy } from './index.js';
/** Re-open ancestor directories but keep siblings excluded for Wings and standard gitignore. */
export function backupPresetIgnored(paths: readonly string[]): string {
  const roots = [...new Set(paths)].sort();
  const ancestors = new Set<string>();
  for (const root of roots) {
    const parts = root.split('/');
    for (let depth = 1; depth < parts.length; depth++)
      ancestors.add(parts.slice(0, depth).join('/'));
  }
  const lines = ['/*'];
  for (const path of [...ancestors].sort()) lines.push(`!/${path}/`, `/${path}/*`);
  for (const root of roots) lines.push(`!/${root}/`, `!/${root}/**`);
  return lines.join('\n');
}
export function backupPresetForFiles(ignored: readonly string[], policy?: GameBackupPolicy) {
  if (!policy?.presets || !ignored?.length) return undefined;
  const lines = ignored.join('\n').replaceAll('\r', '').trimEnd();
  return policy.presets.find((entry) => backupPresetIgnored(entry.paths) === lines);
}

/** Integrations may further narrow or extend their exact allowlist with freshly
 * observed file names. Preserve-mode is mandatory for all such scoped archives. */
export function hasBackupPresetRules(ignored: readonly string[], policy?: GameBackupPolicy) {
  if (!ignored?.length || !policy?.presets?.length) return false;
  const lines = ignored.join('\n').replaceAll('\r', '').trimEnd();
  return policy.presets.some((preset) => {
    const base = backupPresetIgnored(preset.paths);
    return lines === base || lines.startsWith(`${base}\n`);
  });
}
