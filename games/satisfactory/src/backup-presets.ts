import { satisfactoryBlueprintDirectory } from './blueprints.js';
import { satisfactorySaveDirectory, satisfactoryServerSaves } from './world-paths.js';

export const satisfactoryBackupGroups = {
  worlds: [satisfactoryServerSaves],
  blueprints: [satisfactoryBlueprintDirectory],
  settings: [
    'FactoryGame/Saved/Config',
    'FactoryGame/Configs',
    '.config/Epic/FactoryGame/Saved/Config',
  ],
  mods: ['FactoryGame/Mods'],
} as const;
const gameData = [
  satisfactorySaveDirectory,
  ...satisfactoryBackupGroups.settings,
  ...satisfactoryBackupGroups.mods,
];
export const satisfactoryBackupPresets = Object.entries({
  'game-data': gameData,
  'pre-upgrade': gameData,
  ...satisfactoryBackupGroups,
}).map(([id, paths]) => ({
  id,
  labelKey: `games.satisfactory.recovery.preset.${id}`,
  ...(id === 'pre-upgrade' ? { protected: true } : {}),
  paths: [...paths],
}));
