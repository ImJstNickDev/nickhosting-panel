import { valid } from 'semver';
import { satisfiesSatisfactoryModVersion } from './mods-model.js';
import { nativeProfileSchema } from './mods-profile.js';

export function compareSatisfactoryProfile(
  document: unknown,
  inventory: {
    items: readonly { reference: string; version: string | null }[];
    gameVersion: number | null;
  },
) {
  const profile = nativeProfileSchema.parse(document);
  const installed = new Map<string, (string | null)[]>();
  for (const item of inventory.items) {
    const versions = installed.get(item.reference) ?? [];
    versions.push(item.version);
    installed.set(item.reference, versions);
  }
  const enabled = Object.entries(profile.profile.mods)
    .filter(([, mod]) => mod.enabled)
    .map(([ref]) => ref);
  const lock = profile.lockfile?.mods ?? {};
  const references = [...new Set([...enabled, ...Object.keys(lock), ...installed.keys()])].sort();
  const rows = references.map((reference) => {
    const intent = Object.hasOwn(profile.profile.mods, reference)
      ? profile.profile.mods[reference]
      : undefined;
    const resolved = Object.hasOwn(lock, reference) ? lock[reference] : undefined;
    const onServer = installed.get(reference);
    const version = onServer?.length === 1 ? (onServer[0] ?? null) : null;
    const exact = resolved?.version ?? null;
    const policy = intent?.enabled ? intent.version : null;
    const targets = Object.keys(resolved?.targets ?? {})
      .filter((target) => ['Windows', 'WindowsServer', 'LinuxServer'].includes(target))
      .sort();
    const status =
      !policy && !resolved
        ? 'serverOnly'
        : !onServer
          ? 'profileOnly'
          : !version || !valid(version)
            ? 'unknown'
            : exact
              ? !valid(exact)
                ? 'unknown'
                : version === exact
                  ? 'exact'
                  : 'different'
              : policy
                ? satisfiesSatisfactoryModVersion(version, policy)
                  ? 'withinRange'
                  : 'outsideRange'
                : 'unknown';
    return { reference, exact, policy, targets, version, status };
  });
  return {
    name: profile.profile.name,
    clientBuild: profile.metadata?.gameVersion ?? null,
    serverBuild: inventory.gameVersion,
    rows,
  };
}
