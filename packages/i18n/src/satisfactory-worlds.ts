export const satisfactoryWorldsMessages: Record<string, [string, string]> = {
  'games.satisfactory.worlds.prepareBlueprintFolder': [
    'Create blueprint folder',
    'Crea cartella blueprint',
  ],
  'games.satisfactory.worlds.blueprintFolderConflict': [
    'Check the blueprint folder in Files. A path component changed or is not a regular folder.',
    'Controlla la cartella blueprint in File. Una parte del percorso è cambiata o non è una cartella normale.',
  ],
  'games.satisfactory.worlds.blueprintSaveFolderMissing': [
    'The server save folder does not exist yet.',
    'La cartella dei salvataggi del server non esiste ancora.',
  ],
  'games.satisfactory.worlds.blueprintLibrary': ['Blueprint library', 'Libreria blueprint'],
  'games.satisfactory.worlds.blueprintNavigation': [
    'Blueprint navigation',
    'Navigazione blueprint',
  ],
  'games.satisfactory.worlds.blueprintFolder': ['Open folder in Files', 'Apri cartella in File'],
  'games.satisfactory.worlds.blueprintConfig': ['Configuration', 'Configurazione'],
  'games.satisfactory.worlds.blueprintConfigOnly': [
    'Configuration file only',
    'Solo file di configurazione',
  ],
  'games.satisfactory.worlds.searchBlueprints': ['Search blueprints', 'Cerca blueprint'],
  'games.satisfactory.worlds.searchBlueprintSessions': ['Search sessions', 'Cerca sessioni'],
  'games.satisfactory.worlds.noSessionMatches': [
    'No matching sessions.',
    'Nessuna sessione trovata.',
  ],
  'games.satisfactory.worlds.noBlueprintMatches': [
    'No matching blueprints.',
    'Nessun blueprint trovato.',
  ],
  'games.satisfactory.worlds.noBlueprints': [
    'No blueprints in this session.',
    'Questa sessione non contiene blueprint.',
  ],
  'games.satisfactory.worlds.noBlueprintSessions': [
    'No blueprint folders yet. Saving a blueprint in the game creates a folder for its session.',
    'Nessuna cartella blueprint. Salvando un blueprint nel gioco viene creata la cartella della sessione.',
  ],
  'games.satisfactory.worlds.blueprintPages': ['Blueprint pages', 'Pagine dei blueprint'],
  'games.satisfactory.worlds.files': [
    'Upload or download save files',
    'Carica o scarica file di salvataggio',
  ],
  'games.satisfactory.worlds.filesHint': [
    'Opens the save directory in Files. Stop the server before replacing files; return here and refresh after starting it to load an imported save.',
    'Apre la cartella dei salvataggi in File. Arresta il server prima di sostituire file; torna qui e aggiorna dopo averlo avviato per caricare un salvataggio importato.',
  ],
  'games.satisfactory.worlds.uncertain': [
    'The request may have reached the game. Close this dialog and refresh to check the current session and saves before trying again.',
    'La richiesta potrebbe essere arrivata al gioco. Chiudi questa finestra e aggiorna per verificare la sessione e i salvataggi prima di riprovare.',
  ],
  'games.satisfactory.worlds.title': ['Worlds', 'Mondi'],
  'games.satisfactory.worlds.heading': ['FICSIT Worlds', 'Mondi FICSIT'],
  'games.satisfactory.worlds.open': ['Open world', 'Apri mondo'],
  'games.satisfactory.worlds.openNamed': ['Open {name}', 'Apri {name}'],
  'games.satisfactory.worlds.back': ['All worlds', 'Tutti i mondi'],
  'games.satisfactory.worlds.missingWorld': [
    'This world is not present in the latest saved list.',
    'Questo mondo non è presente nell’ultimo elenco salvato.',
  ],
  'games.satisfactory.worlds.refresh': ['Refresh', 'Aggiorna'],
  'games.satisfactory.worlds.save': ['Save world', 'Salva mondo'],
  'games.satisfactory.worlds.create': ['Create world', 'Crea mondo'],
  'games.satisfactory.worlds.load': ['Load save', 'Carica salvataggio'],
  'games.satisfactory.worlds.unconfigured': [
    'Connect the server API in Settings to manage worlds.',
    'Collega l’API del server nelle Impostazioni per gestire i mondi.',
  ],
  'games.satisfactory.worlds.startFirst': [
    'The server is stopped. Saved world information remains available; start it to manage saves.',
    'Il server è spento. Le informazioni salvate restano disponibili; avvialo per gestire i salvataggi.',
  ],
  'games.satisfactory.worlds.readOnly': [
    'You can view saves but cannot change worlds.',
    'Puoi consultare i salvataggi, ma non modificare i mondi.',
  ],
  'games.satisfactory.worlds.pending': [
    'Wait for the current server operation to finish.',
    'Attendi il completamento dell’operazione in corso sul server.',
  ],
  'games.satisfactory.worlds.loadingWorld': [
    'Request accepted. Waiting for the game to load; refreshing saves for up to 30 seconds.',
    'Richiesta accettata. In attesa del caricamento del gioco; aggiornamento dei salvataggi per un massimo di 30 secondi.',
  ],
  'games.satisfactory.worlds.completed': [
    'Request accepted. Refresh to check the current saves.',
    'Richiesta accettata. Aggiorna per verificare i salvataggi attuali.',
  ],
  'games.satisfactory.worlds.search': ['Search worlds', 'Cerca mondi'],
  'games.satisfactory.worlds.noMatches': ['No matching worlds.', 'Nessun mondo trovato.'],
  'games.satisfactory.worlds.empty': [
    'No saves available. Create a world to begin.',
    'Nessun salvataggio disponibile. Crea un mondo per iniziare.',
  ],
  'games.satisfactory.worlds.activeSession': ['Current session', 'Sessione corrente'],
  'games.satisfactory.worlds.modded': ['Modded', 'Con mod'],
  'games.satisfactory.worlds.creative': ['Creative', 'Creativa'],
  'games.satisfactory.worlds.edited': ['Edited save', 'Salvataggio modificato'],
  'games.satisfactory.worlds.savedAt': ['Saved', 'Salvato'],
  'games.satisfactory.worlds.playTime': ['Play time', 'Tempo di gioco'],
  'games.satisfactory.worlds.hours': ['{value} h', '{value} h'],
  'games.satisfactory.worlds.build': ['Game build', 'Build del gioco'],
  'games.satisfactory.worlds.loadNamed': ['Load {name}', 'Carica {name}'],
  'games.satisfactory.worlds.pages': ['Save pages', 'Pagine dei salvataggi'],
  'games.satisfactory.worlds.previous': ['Previous', 'Precedente'],
  'games.satisfactory.worlds.next': ['Next', 'Successiva'],
  'games.satisfactory.worlds.page': ['{page} of {total}', '{page} di {total}'],
  'games.satisfactory.worlds.confirmLoad': [
    'Load “{name}”? Connected players will leave the current world.',
    'Caricare “{name}”? I giocatori connessi usciranno dal mondo attuale.',
  ],
  'games.satisfactory.worlds.saveName': ['Save name', 'Nome salvataggio'],
  'games.satisfactory.worlds.sessionName': ['Session name', 'Nome sessione'],
  'games.satisfactory.worlds.saveNameHint': [
    'Use letters, numbers, underscores or hyphens (up to 80 characters).',
    'Usa lettere, numeri, trattini o underscore (massimo 80 caratteri).',
  ],
  'games.satisfactory.worlds.safetySave': [
    'The current world is saved before switching. If that save fails, the switch is cancelled.',
    'Il mondo attuale viene salvato prima del cambio. Se il salvataggio fallisce, il cambio viene annullato.',
  ],
  'games.satisfactory.worlds.createHint': [
    'Creates a new session with the game’s default settings. Connected players will leave the current world.',
    'Crea una nuova sessione con le impostazioni predefinite del gioco. I giocatori connessi usciranno dal mondo attuale.',
  ],
  'games.satisfactory.worlds.replaceWarning': [
    'A save with this name exists. Choose another name.',
    'Esiste un salvataggio con questo nome. Scegli un altro nome.',
  ],
  'games.satisfactory.worlds.live': ['Live', 'In tempo reale'],
  'games.satisfactory.worlds.cached': ['Saved state', 'Stato salvato'],
  'games.satisfactory.worlds.starting': [
    'The server is starting. Saved worlds remain visible while the game becomes ready.',
    'Il server si sta avviando. I mondi salvati restano visibili mentre il gioco si prepara.',
  ],
  'games.satisfactory.worlds.refreshing': ['Updating worlds…', 'Aggiornamento dei mondi…'],
  'games.satisfactory.worlds.unknown': [
    'No saved world information is available yet. Start the server to read its worlds.',
    'Non sono ancora disponibili informazioni salvate sui mondi. Avvia il server per leggerle.',
  ],
  'games.satisfactory.worlds.worldPages': ['World pages', 'Pagine dei mondi'],
  'games.satisfactory.worlds.transfers': [
    'Import and export saves',
    'Importa ed esporta salvataggi',
  ],
  'games.satisfactory.worlds.unnamed': ['Unnamed world', 'Mondo senza nome'],
  'games.satisfactory.worlds.lastActiveSession': ['Last active session', 'Ultima sessione attiva'],
  'games.satisfactory.worlds.saveCount': [
    '{count, plural, one {# save} other {# saves}}',
    '{count, plural, one {# salvataggio} other {# salvataggi}}',
  ],
  'games.satisfactory.worlds.loadLatest': ['Load latest save', 'Carica ultimo salvataggio'],
  'games.satisfactory.worlds.loadLatestNamed': [
    'Load latest save of {name}',
    'Carica ultimo salvataggio di {name}',
  ],
  'games.satisfactory.worlds.latestSave': ['Latest save', 'Ultimo salvataggio'],
  'games.satisfactory.worlds.history': ['Save history', 'Cronologia salvataggi'],
  'games.satisfactory.worlds.searchSaves': ['Search saves', 'Cerca salvataggi'],
  'games.satisfactory.worlds.saveType': ['Save type', 'Tipo di salvataggio'],
  'games.satisfactory.worlds.all': ['All saves', 'Tutti i salvataggi'],
  'games.satisfactory.worlds.manual': ['Manual save', 'Salvataggio manuale'],
  'games.satisfactory.worlds.autosave': ['Autosave', 'Salvataggio automatico'],
  'games.satisfactory.worlds.safety': [
    'Platform safety save',
    'Salvataggio di sicurezza della piattaforma',
  ],
  'games.satisfactory.worlds.noSaves': ['No matching saves.', 'Nessun salvataggio trovato.'],
  'games.satisfactory.worlds.details': ['Save details', 'Dettagli salvataggio'],
  'games.satisfactory.worlds.filename': ['Filename', 'Nome file'],
  'games.satisfactory.worlds.retention': [
    'Safety save retention',
    'Conservazione dei salvataggi di sicurezza',
  ],
  'games.satisfactory.worlds.retentionHint': [
    'Keep this many verified platform safety saves, including older nh-stop copies. Excess copies are removed after a new safety save and server stop. Manual saves and autosaves are preserved.',
    'Conserva questo numero di salvataggi di sicurezza verificati, inclusi i vecchi nh-stop. Le copie in eccesso vengono rimosse dopo un nuovo salvataggio di sicurezza e l’arresto del server. I salvataggi manuali e automatici restano intatti.',
  ],
  'games.satisfactory.worlds.retentionLocked': [
    'Retention is set by the server environment.',
    'La conservazione è definita dall’ambiente del server.',
  ],
  'games.satisfactory.worlds.retentionKeep': [
    'Safety saves to keep',
    'Salvataggi di sicurezza da conservare',
  ],
  'games.satisfactory.worlds.applyRetention': ['Save retention', 'Salva conservazione'],
  'satisfactory.worlds.retention.capture_skipped': [
    'Safety save preserved without automatic rotation.',
    'Salvataggio di sicurezza conservato senza rotazione automatica.',
  ],
  'satisfactory.worlds.retention.adopted': [
    'An older safety save was verified and included in automatic retention.',
    'Un salvataggio di sicurezza precedente è stato verificato e incluso nella conservazione automatica.',
  ],
  'satisfactory.worlds.retention.adoption_skipped': [
    'An older safety save could not be verified and was preserved.',
    'Non è stato possibile verificare un salvataggio di sicurezza precedente, che è stato conservato.',
  ],
  'satisfactory.worlds.retention.deleted': [
    'Older safety save removed.',
    'Salvataggio di sicurezza precedente rimosso.',
  ],
  'satisfactory.worlds.retention.skipped': [
    'Safety save preserved because its identity could not be confirmed.',
    'Salvataggio di sicurezza conservato perché non è stato possibile confermarne l’identità.',
  ],
};
