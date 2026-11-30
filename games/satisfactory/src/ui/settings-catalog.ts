const messages: Record<string, [string, string]> = {
  'option.crashReports': ['Send crash reports', 'Invia segnalazioni di arresto anomalo'],
  'option.gameplayData': ['Share gameplay data', 'Condividi dati di gioco'],
  'quality.low': ['Low', 'Bassa'],
  'quality.medium': ['Medium', 'Media'],
  'quality.high': ['High', 'Alta'],
  'quality.ultra': ['Ultra', 'Ultra'],
  defaultWeather: ['Default weather', 'Meteo predefinito'],
  lastObservation: ['Last observed {time}', 'Ultima osservazione {time}'],
  unboundObservation: [
    'The world was not recorded with these settings.',
    'Il mondo non è stato registrato insieme a queste impostazioni.',
  ],
  changedSinceReview: [
    'Settings changed on the server. Discard these edits and review the current values.',
    'Le impostazioni sul server sono cambiate. Annulla le modifiche e controlla i valori correnti.',
  ],
  changesToApply: ['Changes to apply', 'Modifiche da applicare'],
  priorValue: ['Previous value', 'Valore precedente'],
  newValue: ['New value', 'Nuovo valore'],
  pendingValue: ['Pending value: {value}', 'Valore in attesa: {value}'],
  draftOffline: [
    'This draft stays open here. When the server is online, review and save it.',
    'La bozza resta aperta qui. Quando il server è online, controllala e salvala.',
  ],
  enabled: ['Enabled', 'Attivo'],
  disabled: ['Disabled', 'Disattivo'],
  replaceToken: ['Replace API token', 'Sostituisci token API'],
  'option.saveOnDisconnect': [
    'Save when a player disconnects',
    'Salva quando un giocatore si disconnette',
  ],
  'option.restartTime': [
    'Daily restart (minutes after midnight UTC)',
    'Riavvio giornaliero (minuti dopo mezzanotte UTC)',
  ],
  'option.seasonalEvents': ['Seasonal events', 'Eventi stagionali'],
  'option.networkQuality': ['Network quality', 'Qualità della rete'],
  'option.weatherPreset': ['Weather preset', 'Condizioni meteo'],
  'option.noPower': ['Build without power requirements', 'Costruisci senza requisiti energetici'],
  'option.noFuel': ['Vehicles without fuel costs', 'Veicoli senza consumo di carburante'],
  'option.disableArachnids': ['Disable arachnid creatures', 'Disattiva creature aracnidi'],
  'advanced.noBuildCost': ['Build without material costs', 'Costruisci senza costi di materiali'],
  advancedNoWorld: [
    'Load or create a world in Worlds to edit its advanced settings.',
    'Carica o crea un mondo in Worlds per modificarne le impostazioni avanzate.',
  ],
  advancedTitle: ['Advanced world settings', 'Impostazioni avanzate del mondo'],
  advancedEnabled: [
    'Creative mode is enabled for this world.',
    'La modalità creativa è attiva per questo mondo.',
  ],
  advancedDisabled: [
    'Saving these settings enables creative mode for this world.',
    'Salvando queste impostazioni si attiva la modalità creativa per questo mondo.',
  ],
  advancedConfirm: [
    'Enable creative mode and apply these settings to the current world',
    'Attiva la modalità creativa e applica queste impostazioni al mondo corrente',
  ],
  advancedEmpty: [
    'The server has not provided any advanced settings.',
    'Il server non ha fornito impostazioni avanzate.',
  ],
  optionsEmpty: [
    'The server has not provided any server options.',
    'Il server non ha fornito opzioni server.',
  ],
  advancedHelp: [
    'These settings apply to the loaded world. Available options depend on the game version and installed mods.',
    'Queste impostazioni si applicano al mondo caricato. Le opzioni disponibili dipendono dalla versione del gioco e dalle mod installate.',
  ],
  advancedWorldChanged: [
    'The active world changed. Cancel these edits before changing the new world.',
    'Il mondo attivo è cambiato. Annulla queste modifiche prima di modificare il nuovo mondo.',
  ],
  retry: ['Retry', 'Riprova'],
};
export const satisfactorySettingsCatalogs = {
  en: Object.fromEntries(
    Object.entries(messages).map(([key, values]) => [`games.satisfactory.api.${key}`, values[0]]),
  ),
  it: Object.fromEntries(
    Object.entries(messages).map(([key, values]) => [`games.satisfactory.api.${key}`, values[1]]),
  ),
};
