const messages: Record<string, [string, string]> = {
  name: ['Blueprint details', 'Dettagli blueprint'],
  import: ['Import blueprints', 'Importa blueprint'],
  chooseFiles: ['Choose blueprint files', 'Seleziona file blueprint'],
  importName: ['Name for {name}', 'Nome per {name}'],
  ignored: ['Unsupported files skipped: {count}', 'File non supportati esclusi: {count}'],
  importReady: ['Import {ready} of {total}', 'Importa {ready} di {total}'],
  tooMany: ['Choose up to 500 files at a time.', 'Seleziona fino a 500 file per volta.'],
  changed: [
    'The destination changed. Review the list again.',
    'La destinazione è cambiata. Ricontrolla l’elenco.',
  ],
  invalidName: ['Skipped. Enter a valid blueprint name.', 'Escluso. Inserisci un nome valido.'],
  configurationOnly: [
    'Skipped. Select the matching .sbp layout as well.',
    'Escluso. Seleziona anche la struttura .sbp corrispondente.',
  ],
  duplicate: [
    'Skipped. More than one selected file would use the same destination.',
    'Escluso. Più file selezionati userebbero la stessa destinazione.',
  ],
  occupied: [
    'Skipped. This name is in use. Rename the import to keep both blueprints.',
    'Escluso. Il nome è già in uso. Rinomina il blueprint da importare per conservarli entrambi.',
  ],
  files: ['Blueprint files', 'File del blueprint'],
  blueprint: ['Layout', 'Struttura'],
  config: ['Configuration', 'Configurazione'],
  optional: ['Not included (optional)', 'Non inclusa (facoltativa)'],
  noLayout: [
    'No matching layout in this folder',
    'Nessuna struttura corrispondente in questa cartella',
  ],
  selected: ['Selected file', 'File selezionato'],
  description: ['Description', 'Descrizione'],
  emptyDescription: ['No description', 'Nessuna descrizione'],
  dimensions: ['Designer size (foundations)', 'Dimensioni del designer (fondamenta)'],
  saveVersion: ['Save format', 'Formato salvataggio'],
  build: ['Game build', 'Build del gioco'],
  unsupported: [
    'No readable blueprint metadata in this header.',
    'Questa intestazione non contiene metadati blueprint leggibili.',
  ],
  unavailable: [
    'Could not read the blueprint details.',
    'Impossibile leggere i dettagli del blueprint.',
  ],
  loading: ['Reading blueprint…', 'Lettura del blueprint…'],
};
const catalog = (locale: 0 | 1) =>
  Object.fromEntries(
    Object.entries(messages).map(([field, value]) => [
      `games.satisfactory.viewers.blueprint.${field}`,
      value[locale],
    ]),
  );
export const blueprintViewerCatalogs = { en: catalog(0), it: catalog(1) };
