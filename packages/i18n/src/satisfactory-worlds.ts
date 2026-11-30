export const satisfactoryWorldsMessages: Record<string, [string, string]> = {
  'games.satisfactory.storage.title': ['Game data usage', 'Spazio dei dati di gioco'],
  'games.satisfactory.storage.saves': ['World saves', 'Salvataggi dei mondi'],
  'games.satisfactory.storage.blueprints': ['Blueprints', 'Blueprint'],
  'games.satisfactory.storage.mods': ['Installed mods', 'Mod installate'],
  'games.satisfactory.storage.configuration': ['Configuration', 'Configurazione'],
  'games.satisfactory.storage.logs': ['Logs', 'Log'],
  'games.satisfactory.storage.crashes': ['Crash reports', 'Report di crash'],
  'games.satisfactory.storage.files': ['{count} files', '{count} file'],
  'games.satisfactory.storage.incomplete': [
    'Partial totals. Some directories could not be counted in this scan.',
    'Totali parziali. Alcune cartelle non sono state conteggiate in questa scansione.',
  ],
  'games.satisfactory.diagnostics.title': ['Startup diagnostics', 'Diagnostica avvio'],
  'games.satisfactory.diagnostics.noFailure': [
    'No startup failure found in the observed activity from the last seven days.',
    'Nessun errore di avvio rilevato nell’attività osservata degli ultimi sette giorni.',
  ],
  'games.satisfactory.diagnostics.failedStart': [
    'Failed startup request',
    'Richiesta di avvio non riuscita',
  ],
  'games.satisfactory.diagnostics.unconfirmedStart': [
    'Startup request with unconfirmed outcome',
    'Richiesta di avvio con esito da confermare',
  ],
  'games.satisfactory.diagnostics.crashNearStart': [
    'Native crash report within ten minutes of a startup request',
    'Report di crash del gioco entro dieci minuti da una richiesta di avvio',
  ],
  'games.satisfactory.diagnostics.crashAt': [
    'Latest native crash report: {time}',
    'Ultimo report di crash del gioco: {time}',
  ],
  'games.satisfactory.diagnostics.nativeUnavailable': [
    'The native crash folder could not be checked.',
    'Impossibile controllare la cartella dei crash del gioco.',
  ],
  'games.satisfactory.diagnostics.changes': ['Changes since {time}', 'Modifiche dal {time}'],
  'games.satisfactory.diagnostics.noChanges': [
    'No relevant changes recorded.',
    'Nessuna modifica pertinente registrata.',
  ],
  'games.satisfactory.diagnostics.mods': ['Mod operation', 'Operazione sulle mod'],
  'games.satisfactory.diagnostics.settings': ['Settings change', 'Modifica delle impostazioni'],
  'games.satisfactory.diagnostics.configurationFiles': [
    'Configuration file change',
    'Modifica dei file di configurazione',
  ],
  'games.satisfactory.diagnostics.modFiles': ['Mod file change', 'Modifica dei file delle mod'],
  'games.satisfactory.diagnostics.reinstall': ['Server reinstall', 'Reinstallazione del server'],
  'games.satisfactory.diagnostics.restore': ['Backup restore', 'Ripristino backup'],
  'games.satisfactory.diagnostics.limited': [
    'The report covers the most recent matching entries. Open Activity for the full history.',
    'Il report include gli eventi pertinenti più recenti. Apri Attività per la cronologia completa.',
  ],
  'games.satisfactory.diagnostics.preview': [
    'Preview exported JSON',
    'Anteprima del JSON da esportare',
  ],
  'games.satisfactory.diagnostics.download': ['Download report', 'Scarica report'],
  'games.satisfactory.worldFiles.title': ['Save files on disk', 'Salvataggi su disco'],
  'games.satisfactory.worldFiles.import': ['Import save', 'Importa salvataggio'],
  'games.satisfactory.worldFiles.upload': ['Upload save', 'Carica file'],
  'games.satisfactory.worldFiles.choose': ['Save file (.sav)', 'File di salvataggio (.sav)'],
  'games.satisfactory.worldFiles.filename': [
    'Destination filename',
    'Nome del file di destinazione',
  ],
  'games.satisfactory.worldFiles.occupied': [
    'This name is in use. Choose another filename.',
    'Questo nome è già in uso. Scegli un altro nome.',
  ],
  'games.satisfactory.worldFiles.invalidFile': [
    'Choose a world save with a valid .sav filename.',
    'Scegli un salvataggio del mondo con un nome .sav valido.',
  ],
  'games.satisfactory.worldFiles.invalidHeader': [
    'The save header could not be read.',
    'Impossibile leggere l’intestazione del salvataggio.',
  ],
  'games.satisfactory.worldFiles.differentBuild': [
    'The save records build {save}. The server reported NetCL {server} on {at}. You can upload it and check it by loading it in Worlds.',
    'Il salvataggio riporta la build {save}. Il server ha segnalato il NetCL {server} il {at}. Puoi caricare il file e verificarlo aprendo il salvataggio in Mondi.',
  ],
  'games.satisfactory.worldFiles.preflight': [
    'The header is readable. After uploading, select the save in Worlds to load it in the game.',
    'L’intestazione è leggibile. Dopo il caricamento seleziona il salvataggio in Mondi per aprirlo nel gioco.',
  ],
  'games.satisfactory.worldFiles.build': ['Build {build}', 'Build {build}'],
  'games.satisfactory.worldFiles.session': ['Session', 'Sessione'],
  'games.satisfactory.worldFiles.noFolder': [
    'This server has no save folder yet.',
    'Il server non ha ancora una cartella per i salvataggi.',
  ],
  'games.satisfactory.worldFiles.createFolder': ['Create save folder', 'Crea cartella salvataggi'],
  'games.satisfactory.worldFiles.missing': [
    'The game save directory is missing. Check the installation in Files.',
    'La cartella di salvataggio del gioco è assente. Controlla l’installazione in File.',
  ],
  'games.satisfactory.worldFiles.folderConflict': [
    'Check the save directory in Files. A path component changed or is not a regular folder.',
    'Controlla la cartella di salvataggio in File. Una parte del percorso è cambiata o non è una cartella normale.',
  ],
  'games.satisfactory.worldFiles.empty': [
    'No world saves on disk.',
    'Nessun salvataggio del mondo su disco.',
  ],
  'games.satisfactory.worldFiles.noMatches': [
    'No matching save files.',
    'Nessun file di salvataggio corrispondente.',
  ],
  'games.satisfactory.worldFiles.search': ['Search filenames', 'Cerca per nome file'],
  'games.satisfactory.worldFiles.pages': ['Save file pages', 'Pagine dei file di salvataggio'],
  'games.satisfactory.worldFiles.onDisk': [
    'Details come from save headers. Worlds shows the session observed by the game.',
    'I dettagli provengono dalle intestazioni dei file. In Mondi trovi la sessione rilevata dal gioco.',
  ],
  'games.satisfactory.blueprintActions.copy': ['Copy {name}', 'Copia {name}'],
  'games.satisfactory.blueprintActions.rename': ['Rename {name}', 'Rinomina {name}'],
  'games.satisfactory.blueprintActions.delete': ['Delete {name}', 'Elimina {name}'],
  'games.satisfactory.blueprintActions.name': ['Blueprint name', 'Nome del blueprint'],
  'games.satisfactory.blueprintActions.destination': [
    'Destination session',
    'Sessione di destinazione',
  ],
  'games.satisfactory.blueprintActions.deleteFiles': [
    'Delete these files from this session?',
    'Eliminare questi file da questa sessione?',
  ],
  'games.satisfactory.blueprintActions.check': ['Resume operation', 'Riprendi operazione'],
  'games.satisfactory.blueprintActions.checkNamed': [
    'Resume operation for {name}',
    'Riprendi operazione per {name}',
  ],
  'games.satisfactory.blueprintActions.checkOrigin': [
    'Resume operation for {name} from {session}',
    'Riprendi operazione per {name} da {session}',
  ],
  'games.satisfactory.blueprintActions.conflict': [
    'The blueprint or its destination changed. Check the files or choose another name.',
    'Il blueprint o la destinazione sono cambiati. Controlla i file o scegli un altro nome.',
  ],
  'games.satisfactory.blueprintActions.uncertain': [
    'The server has not confirmed the result. Resume to continue the same operation.',
    'Il server deve ancora confermare l’esito. Riprendi per proseguire con la stessa operazione.',
  ],
  'games.satisfactory.blueprintActions.copyDone': [
    'Copied {target} to {session}.',
    '{target} copiato in {session}.',
  ],
  'games.satisfactory.blueprintActions.renameDone': [
    'Renamed {name} to {target}.',
    '{name} rinominato in {target}.',
  ],
  'games.satisfactory.blueprintActions.deleteDone': ['Deleted {name}.', '{name} eliminato.'],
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
  'games.satisfactory.worlds.transition.requested': [
    'World change requested for {name}.',
    'Cambio di mondo richiesto per {name}.',
  ],
  'games.satisfactory.worlds.transition.waiting': [
    'Waiting for the game to report {name} as active.',
    'In attesa che il gioco segnali {name} come attivo.',
  ],
  'games.satisfactory.worlds.transition.active': [
    'The game reports {name} as the active session.',
    'Il gioco segnala {name} come sessione attiva.',
  ],
  'games.satisfactory.worlds.transition.unconfirmed': [
    'The game has not confirmed {name} as active. Refresh to check again.',
    'Il gioco non ha confermato {name} come attivo. Aggiorna per ricontrollare.',
  ],
  'games.satisfactory.worlds.startingLocation': ['Starting area', 'Zona iniziale'],
  'games.satisfactory.worlds.location.0': ['Random', 'Casuale'],
  'games.satisfactory.worlds.location.1': ['Grass Fields', 'Praterie'],
  'games.satisfactory.worlds.location.2': ['Rocky Desert', 'Deserto roccioso'],
  'games.satisfactory.worlds.location.3': ['Northern Forest', 'Foresta settentrionale'],
  'games.satisfactory.worlds.location.4': ['Dune Desert', 'Deserto delle dune'],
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
  'games.satisfactory.worlds.annotation.edit': [
    'Save details · {name}',
    'Dettagli del salvataggio · {name}',
  ],
  'games.satisfactory.worlds.annotation.note': ['Shared note', 'Nota condivisa'],
  'games.satisfactory.worlds.annotation.pinned': ['Pinned', 'In evidenza'],
  'games.satisfactory.worlds.annotation.retain': [
    'Pin this save and keep it during automatic safety-save cleanup',
    'Metti in evidenza e conserva durante la pulizia automatica dei salvataggi di sicurezza',
  ],
  'games.satisfactory.worlds.annotation.action': [
    'Edit note and pin',
    'Modifica nota e protezione',
  ],
  'games.satisfactory.worlds.annotation.reload': [
    'Reload latest note',
    'Ricarica la nota più recente',
  ],
  'games.satisfactory.worlds.modProfile.title': ['Recorded mod profile', 'Profilo mod registrato'],
  'games.satisfactory.worlds.modProfile.empty': [
    'No mod profile recorded for this world.',
    'Nessun profilo mod registrato per questo mondo.',
  ],
  'games.satisfactory.worlds.modProfile.managed': [
    'Panel mod selection',
    'Selezione mod del pannello',
  ],
  'games.satisfactory.worlds.modProfile.record': [
    'Record last applied mod set',
    'Registra le ultime mod applicate',
  ],
  'games.satisfactory.worlds.modProfile.update': [
    'Update from last applied mod set',
    'Aggiorna dalle ultime mod applicate',
  ],
  'games.satisfactory.worlds.modProfile.remove': ['Remove association', 'Rimuovi associazione'],
  'games.satisfactory.worlds.worldBundle': [
    'Export save with blueprints and mod profile',
    'Esporta salvataggio con blueprint e profilo mod',
  ],
  'games.satisfactory.overview.tools.page': ['Page {page}', 'Pagina {page}'],
  'games.satisfactory.worlds.latestRecovery': [
    'Latest safety save',
    'Ultimo salvataggio di sicurezza',
  ],
  'games.satisfactory.overview.tools.metrics': ['Recorded usage', 'Consumi misurati'],
  'games.satisfactory.overview.tools.time': ['Observed', 'Rilevazione'],
  'games.satisfactory.overview.tools.join': [
    'In Satisfactory, open Server Manager, choose Add Server and enter this address.',
    'In Satisfactory apri Server Manager, scegli Aggiungi server e inserisci questo indirizzo.',
  ],
  'games.satisfactory.overview.tools.network': [
    'Open network configuration',
    'Apri configurazione di rete',
  ],
  'games.satisfactory.overview.tools.connectionHistory': [
    'Connection and resource history',
    'Connessione e storico dei consumi',
  ],
  'games.satisfactory.overview.tools.hour': ['Last hour', 'Ultima ora'],
  'games.satisfactory.overview.tools.day': ['Last 24 hours', 'Ultime 24 ore'],
  'games.satisfactory.overview.tools.occupied': [
    'Automatic sleep is on hold while players are connected ({count}).',
    'La sospensione automatica è in attesa che i giocatori connessi escano ({count}).',
  ],
  'games.satisfactory.worlds.testCopy': ['Copy save for testing', 'Copia salvataggio per i test'],
  'games.satisfactory.worlds.testCopyHint': [
    'Create a separate save file from {name} in the same game session. You can load the copy explicitly from Worlds.',
    'Crea un file di salvataggio separato da {name} nella stessa sessione di gioco. Puoi caricare la copia dalla scheda Mondi.',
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
