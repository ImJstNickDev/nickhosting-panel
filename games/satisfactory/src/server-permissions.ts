import type { ServerPermissionDefinition } from '@nickhosting/core';

const actions = {
  overview: ['read'],
  worlds: ['read', 'write'],
  settings: ['read', 'write', 'credentials'],
  mods: ['read', 'write'],
  diagnostics: ['read'],
} as const;
export const satisfactoryServerPermissions: ServerPermissionDefinition[] = Object.entries(
  actions,
).flatMap(([name, entries]) =>
  entries.map((action) => ({
    key: `game.satisfactory.${name}.${action}`,
    resource: `game.satisfactory.${name}`,
    kind: action === 'read' || action === 'write' ? action : 'additional',
    legacy: action === 'read' ? 'read' : 'manage',
    labelKey: `games.satisfactory.permissions.${action}`,
    resourceLabelKey: `games.satisfactory.permissions.resource.${name}`,
  })),
);
