/** Linux dedicated server save root relative to the existing provider file service. */
export const satisfactorySaveDirectory = '.config/Epic/FactoryGame/Saved/SaveGames';

export const satisfactoryServerSaves = `${satisfactorySaveDirectory}/server`;
/** Unreal starting-location identifiers. The empty value asks the game to choose. */
export const satisfactoryStartingLocations = [
  '',
  'Grass Fields',
  'Rocky Desert',
  'Northern Forest',
  'DuneDesert',
] as const;
export type SatisfactoryStartingLocation = (typeof satisfactoryStartingLocations)[number];
