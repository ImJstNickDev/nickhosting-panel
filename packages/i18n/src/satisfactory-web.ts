export const satisfactoryWebMessages: Record<string, [string, string]> = {
  'games.satisfactory.notifications.title': ['Operation notifications', 'Notifiche operazioni'],
  'games.satisfactory.notifications.enable': [
    'Notify me of completed or failed operations in this server’s panel',
    'Avvisami nel pannello di questo server quando un’operazione termina o fallisce',
  ],
  'games.satisfactory.notifications.completed': [
    '{count, plural, one {# operation completed} other {# operations completed}}',
    '{count, plural, one {# operazione completata} other {# operazioni completate}}',
  ],
  'games.satisfactory.notifications.failed': [
    '{count, plural, one {# operation failed} other {# operations failed}}',
    '{count, plural, one {# operazione non riuscita} other {# operazioni non riuscite}}',
  ],
  'games.satisfactory.permissions.resource.overview': ['FICSIT Overview', 'Panoramica FICSIT'],
  'games.satisfactory.permissions.resource.worlds': ['FICSIT Worlds', 'Mondi FICSIT'],
  'games.satisfactory.permissions.resource.settings': ['FICSIT Settings', 'Impostazioni FICSIT'],
  'games.satisfactory.permissions.resource.mods': ['Satisfactory mods', 'Mod di Satisfactory'],
  'games.satisfactory.permissions.resource.diagnostics': [
    'Satisfactory diagnostics',
    'Diagnostica di Satisfactory',
  ],
  'games.satisfactory.permissions.read': ['View', 'Visualizza'],
  'games.satisfactory.permissions.write': ['Manage', 'Gestisci'],
  'games.satisfactory.permissions.credentials': [
    'Connect native server API',
    'Collega API nativa del server',
  ],
  'games.satisfactory.api.option.autoPause': [
    'Pause when no players are connected',
    'Pausa quando non ci sono giocatori connessi',
  ],
  'games.satisfactory.api.option.autosaveInterval': [
    'Autosave interval (seconds)',
    'Intervallo di salvataggio automatico (secondi)',
  ],
  'games.satisfactory.mods.title': ['Mods', 'Mod'],
  'games.satisfactory.mods.applyHint': [
    'Stop the server before applying changes. Dependencies are included; start it again after the operation finishes.',
    'Arresta il server prima di applicare le modifiche. Le dipendenze sono incluse; riavvialo al termine dell’operazione.',
  ],
  'games.satisfactory.mods.selected': ['Selected mods', 'Mod selezionate'],
  'games.satisfactory.mods.empty': ['No mods selected.', 'Nessuna mod selezionata.'],
  'games.satisfactory.mods.changeVersion': ['Change version', 'Cambia versione'],
  'games.satisfactory.mods.apply': ['Apply changes', 'Applica modifiche'],
  'games.satisfactory.mods.dependencies': [
    'Installed mods and dependencies',
    'Mod e dipendenze installate',
  ],
  'games.satisfactory.mods.search': ['Search SMR', 'Cerca su SMR'],
  'games.satisfactory.mods.searchHint': [
    'Enter at least 3 characters, or leave empty to browse all mods.',
    'Inserisci almeno 3 caratteri, oppure lascia vuoto per sfogliare tutte le mod.',
  ],
  'games.satisfactory.mods.results': ['{count, plural, one {# mod} other {# mods}}', '{count} mod'],
  'games.satisfactory.mods.noDependencies': [
    'No managed mods installed.',
    'Nessuna mod gestita installata.',
  ],
  'games.satisfactory.mods.noResults': ['No matching mods.', 'Nessuna mod trovata.'],
  'games.satisfactory.mods.pages': ['Mod catalog pages', 'Pagine del catalogo mod'],
  'games.satisfactory.mods.previous': ['Previous', 'Precedente'],
  'games.satisfactory.mods.next': ['Next', 'Successiva'],
  'games.satisfactory.mods.versionPolicy': ['Version policy', 'Criterio di versione'],
  'games.satisfactory.mods.exactVersion': ['Selected version only', 'Solo la versione selezionata'],
  'games.satisfactory.mods.minimumVersion': [
    'This version or newer',
    'Questa versione o successive',
  ],
  'games.satisfactory.mods.version': [
    'Version and game build requirement',
    'Versione e build del gioco richiesta',
  ],
  'games.satisfactory.mods.chooseVersion': ['Select a version', 'Seleziona una versione'],
  'games.satisfactory.mods.noVersions': [
    'No Linux server versions available.',
    'Nessuna versione disponibile per server Linux.',
  ],
  'games.satisfactory.mods.optional': ['optional', 'opzionale'],
  'games.satisfactory.mods.select': ['Select version', 'Seleziona versione'],
  'games.satisfactory.mods.installed': ['Installed', 'Installate'],
  'games.satisfactory.mods.discover': ['Discover', 'Scopri'],
  'games.satisfactory.mods.review': ['Review changes', 'Rivedi modifiche'],
  'games.satisfactory.mods.back': ['Back to discovery', 'Torna al catalogo'],
  'games.satisfactory.mods.refresh': ['Read server files again', 'Rileggi i file del server'],
  'games.satisfactory.mods.profiles': ['Profiles', 'Profili'],
  'games.satisfactory.mods.connectSmm': [
    'Connect Satisfactory Mod Manager',
    'Collega Satisfactory Mod Manager',
  ],
  'games.satisfactory.mods.uncertain': [
    'The request outcome is unknown. Retry the same request to recover its result before making other changes.',
    'L’esito della richiesta è sconosciuto. Riprova la stessa richiesta per recuperare il risultato prima di altre modifiche.',
  ],
  'games.satisfactory.mods.readonly': [
    'You can view mods but cannot change them.',
    'Puoi consultare le mod, ma non modificarle.',
  ],
  'games.satisfactory.mods.externalActive': [
    'SMM management is active. Panel installation and automatic wake are suspended.',
    'La gestione tramite SMM è attiva. Le installazioni dal pannello e il risveglio automatico sono sospesi.',
  ],
  'games.satisfactory.mods.externalManage': ['Manage SMM session', 'Gestisci sessione SMM'],
  'games.satisfactory.mods.diverged': [
    'Server files differ from the last panel installation. Review external changes before applying another selection.',
    'I file del server differiscono dall’ultima installazione del pannello. Verifica le modifiche esterne prima di applicare un’altra selezione.',
  ],
  'games.satisfactory.mods.reconcile': ['Adopt inspected files', 'Adotta i file verificati'],
  'games.satisfactory.mods.searchInstalled': [
    'Search installed mods',
    'Cerca nelle mod installate',
  ],
  'games.satisfactory.mods.filter': ['Show', 'Mostra'],
  'games.satisfactory.mods.all': ['All mods', 'Tutte le mod'],
  'games.satisfactory.mods.enabled': ['Enabled', 'Abilitate'],
  'games.satisfactory.mods.disableQueued': ['Queued for disabling', 'Disattivazione in attesa'],
  'games.satisfactory.mods.dependencyKept': [
    'Disabled in profile; still required',
    'Disabilitata nel profilo; ancora necessaria',
  ],
  'games.satisfactory.mods.disabled': ['Disabled', 'Disabilitate'],
  'games.satisfactory.mods.external': ['Externally managed', 'Gestite esternamente'],
  'games.satisfactory.mods.checkingUpdates': ['Checking updates…', 'Ricerca aggiornamenti…'],
  'games.satisfactory.mods.checkUpdates': ['Check updates', 'Cerca aggiornamenti'],
  'games.satisfactory.mods.updateAll': ['Select all updates', 'Seleziona tutti gli aggiornamenti'],
  'games.satisfactory.mods.noUpdates': [
    'No compatible updates available.',
    'Nessun aggiornamento compatibile disponibile.',
  ],
  'games.satisfactory.mods.readingInventory': [
    'Reading installed mods…',
    'Lettura delle mod installate…',
  ],
  'games.satisfactory.mods.notInstalled': ['Not installed', 'Non installata'],
  'games.satisfactory.mods.dependency': ['Dependency', 'Dipendenza'],
  'games.satisfactory.mods.gameFeature': ['Game Feature', 'Game Feature'],
  'games.satisfactory.mods.updateTo': ['Update to {version}', 'Aggiorna alla {version}'],
  'games.satisfactory.mods.enable': ['Enable {name}', 'Abilita {name}'],
  'games.satisfactory.mods.disable': ['Disable {name}', 'Disabilita {name}'],
  'games.satisfactory.mods.changeVersionFor': [
    'Change version of {name}',
    'Cambia versione di {name}',
  ],
  'games.satisfactory.mods.remove': ['Remove {name}', 'Rimuovi {name}'],
  'games.satisfactory.mods.unmanagedRemain': [
    'Manually installed, unmanaged mods remain on the server and can still load.',
    'Le mod installate manualmente e non gestite restano sul server e possono ancora essere caricate.',
  ],
  'games.satisfactory.mods.vanilla': [
    'Disable managed mods, keeping this selection',
    'Disabilita le mod gestite, conservando la selezione',
  ],
  'games.satisfactory.mods.rollback': ['Restore previous mod set', 'Ripristina le mod precedenti'],
  'games.satisfactory.mods.selectMod': ['Select {name}', 'Seleziona {name}'],
  'games.satisfactory.mods.stopBeforeApply': [
    'Stop the server before applying this plan.',
    'Arresta il server prima di applicare questo piano.',
  ],
  'games.satisfactory.mods.resolving': [
    'Resolving dependencies and preparing mod files…',
    'Risoluzione delle dipendenze e preparazione dei file delle mod…',
  ],
  'games.satisfactory.mods.preparationRetry': [
    'Preparation could not be confirmed. Retry to recover the request; you can still change your selection.',
    'Non è stato possibile confermare la preparazione. Riprova per recuperare la richiesta; puoi ancora modificare la selezione.',
  ],
  'games.satisfactory.mods.backgroundPreparing': [
    'Preparing this selection in the background. You can keep choosing mods.',
    'Preparazione della selezione in background. Puoi continuare a scegliere le mod.',
  ],
  'games.satisfactory.mods.prepared': [
    'Selection prepared. Review the changes before applying.',
    'Selezione pronta. Rivedi le modifiche prima di applicarle.',
  ],
  'games.satisfactory.mods.checkingInventory': [
    'Checking the current server files…',
    'Verifica dei file attuali del server…',
  ],
  'games.satisfactory.mods.queuedPreparation': [
    'Waiting for preparation to start…',
    'In attesa dell’avvio della preparazione…',
  ],
  'games.satisfactory.mods.resolveAgain': ['Resolve again', 'Ricalcola il piano'],
  'games.satisfactory.mods.reviewHint': [
    'Resolve the selection to inspect all file and dependency changes.',
    'Risolvi la selezione per verificare tutte le modifiche a file e dipendenze.',
  ],
  'games.satisfactory.mods.resolve': ['Resolve changes', 'Calcola le modifiche'],
  'games.satisfactory.mods.stalePlan': [
    'The server state has changed. Resolve a new plan before applying.',
    'Lo stato del server è cambiato. Ricalcola il piano prima di applicarlo.',
  ],
  'games.satisfactory.mods.unapplied': [
    'Selection has unapplied changes.',
    'La selezione contiene modifiche non applicate.',
  ],
  'games.satisfactory.mods.discard': [
    'Discard selection changes',
    'Annulla le modifiche alla selezione',
  ],
  'games.satisfactory.mods.incompatible': ['Incompatible build', 'Build incompatibile'],
  'games.satisfactory.mods.compatibilityUnknown': [
    'Build compatibility is unknown. The dependency resolver will validate this selection.',
    'La compatibilità con la build è sconosciuta. Il risolutore delle dipendenze verificherà la selezione.',
  ],
  'games.satisfactory.mods.changelog': ['Release notes', 'Note di rilascio'],
  'games.satisfactory.mods.activeProfile': ['Applied profile', 'Profilo applicato'],
  'games.satisfactory.mods.loadProfile': ['Load selection', 'Carica selezione'],
  'games.satisfactory.mods.exportProfile': ['Export {name} for SMM', 'Esporta {name} per SMM'],
  'games.satisfactory.mods.editProfile': ['Edit profile {name}', 'Modifica il profilo {name}'],
  'games.satisfactory.mods.deleteProfile': ['Delete profile {name}', 'Elimina il profilo {name}'],
  'games.satisfactory.mods.profileName': ['Profile name', 'Nome del profilo'],
  'games.satisfactory.mods.saveProfileHint': [
    'Save the current selection, including disabled mods. This does not install files.',
    'Salva la selezione corrente, comprese le mod disabilitate. Questa azione non installa file.',
  ],
  'games.satisfactory.mods.saveProfile': ['Save profile', 'Salva profilo'],
  'games.satisfactory.mods.createProfile': ['Create profile', 'Crea profilo'],
  'games.satisfactory.mods.compare.title': [
    'Compare a client profile with installed mods',
    'Confronta un profilo client con le mod installate',
  ],
  'games.satisfactory.mods.compare.invalid': [
    'Choose a valid SMM3 profile up to 2 MiB.',
    'Scegli un profilo SMM3 valido fino a 2 MiB.',
  ],
  'games.satisfactory.mods.compare.builds': [
    'Profile build {client} · Server build {server}',
    'Build del profilo {client} · Build del server {server}',
  ],
  'games.satisfactory.mods.compare.empty': [
    'The profile and server inventory are empty.',
    'Il profilo e l’inventario del server sono vuoti.',
  ],
  'games.satisfactory.mods.compare.exact': ['Same locked version', 'Stessa versione del lockfile'],
  'games.satisfactory.mods.compare.different': [
    'Different locked version',
    'Versione diversa dal lockfile',
  ],
  'games.satisfactory.mods.compare.withinRange': [
    'Installed version satisfies the profile policy',
    'La versione installata rispetta la regola del profilo',
  ],
  'games.satisfactory.mods.compare.outsideRange': [
    'Installed version falls outside the profile policy',
    'La versione installata non rientra nella regola del profilo',
  ],
  'games.satisfactory.mods.compare.profileOnly': [
    'Present only in the profile',
    'Presente solo nel profilo',
  ],
  'games.satisfactory.mods.compare.serverOnly': [
    'Present only on the server',
    'Presente solo sul server',
  ],
  'games.satisfactory.mods.compare.unknown': [
    'Installed version cannot be compared',
    'Versione installata non confrontabile',
  ],
  'games.satisfactory.mods.compare.profile': ['Profile: {value}', 'Profilo: {value}'],
  'games.satisfactory.mods.compare.server': ['Installed: {value}', 'Installata: {value}'],
  'games.satisfactory.mods.compare.targets': [
    'Targets in profile: {value}',
    'Piattaforme nel profilo: {value}',
  ],
  'games.satisfactory.mods.openConfig': ['Open {name} in Files', 'Apri {name} in File'],
  'games.satisfactory.mods.smmInspection': [
    'Inspect the installation seen by the panel',
    'Esamina l’installazione rilevata dal pannello',
  ],
  'games.satisfactory.mods.smmBuild': [
    'Detected game build: {value}',
    'Build del gioco rilevata: {value}',
  ],
  'games.satisfactory.mods.smmDetected': [
    'Detected mod folders: {count}',
    'Cartelle mod rilevate: {count}',
  ],
  'games.satisfactory.mods.importProfile': [
    'Import SMM profile (.smmprofile)',
    'Importa profilo SMM (.smmprofile)',
  ],
  'games.satisfactory.mods.externalIntro': [
    'Use SMM’s Manage Servers with this server’s SFTP access. Entering SMM management stops the server and keeps automatic wake suspended while you edit.',
    'Usa Gestisci server di SMM con l’accesso SFTP di questo server. La gestione tramite SMM arresta il server e mantiene sospeso il risveglio automatico durante le modifiche.',
  ],
  'games.satisfactory.mods.externalSteps': [
    'Connect SMM through SFTP, choosing the installation root containing FactoryServer.sh (normally /). Close SMM’s connection when finished, then reread and reconcile the server files.',
    'Collega SMM tramite SFTP, scegliendo la radice dell’installazione contenente FactoryServer.sh (normalmente /). Al termine chiudi la connessione di SMM, poi rileggi e riconcilia i file del server.',
  ],
  'games.satisfactory.mods.externalStopping': [
    'Wait for the server to stop before changing files with SMM.',
    'Attendi l’arresto del server prima di modificare i file con SMM.',
  ],
  'games.satisfactory.mods.externalReady': [
    'The server is stopped. You can now edit with SMM.',
    'Il server è arrestato. Ora puoi modificare le mod con SMM.',
  ],
  'games.satisfactory.mods.sftp': [
    'Open SFTP connection details',
    'Apri i dati di connessione SFTP',
  ],
  'games.satisfactory.mods.externalProfileHint': [
    'SMM profiles stay on your computer. Import the updated .smmprofile here to preserve selected versions and disabled mods. An SFTP connection does not synchronize profiles.',
    'I profili SMM restano sul tuo computer. Importa qui il .smmprofile aggiornato per conservare versioni selezionate e mod disabilitate. La connessione SFTP non sincronizza i profili.',
  ],
  'games.satisfactory.mods.finishExternal': ['Finish SMM management', 'Termina gestione SMM'],
  'games.satisfactory.mods.beginExternal': [
    'Stop and enable SMM management',
    'Arresta e abilita gestione SMM',
  ],
  'games.satisfactory.mods.stop': ['Stop server', 'Arresta server'],
  'games.satisfactory.mods.stopTitle': [
    'Save and stop the server?',
    'Salvare e arrestare il server?',
  ],
  'games.satisfactory.mods.stopHint': [
    'Connected players will be disconnected. Your mod selection stays here; resolve and apply it after the server stops.',
    'I giocatori connessi verranno disconnessi. La selezione delle mod resta qui; calcola e applica il piano dopo l’arresto.',
  ],
  'games.satisfactory.mods.rollbackTitle': [
    'Restore the previous mod set?',
    'Ripristinare le mod precedenti?',
  ],
  'games.satisfactory.mods.rollbackHint': [
    'The previous managed mod files and selection will replace the current set. The server must remain stopped. World saves are not restored.',
    'I file delle mod gestite e la selezione precedenti sostituiranno quelli correnti. Il server deve restare arrestato. I salvataggi del mondo non vengono ripristinati.',
  ],
  'games.satisfactory.mods.externalTitle': [
    'Switch to SMM management?',
    'Passare alla gestione SMM?',
  ],
  'games.satisfactory.mods.externalHint': [
    'The server will save and stop. Automatic wake and panel mod installations remain suspended until you finish. Avoid editing the same files from another connection.',
    'Il server salverà e si arresterà. Il risveglio automatico e le installazioni dal pannello resteranno sospesi fino al termine. Evita di modificare gli stessi file da altre connessioni.',
  ],
  'games.satisfactory.mods.reconcileTitle': [
    'Adopt the inspected server files?',
    'Adottare i file verificati del server?',
  ],
  'games.satisfactory.mods.reconcileHint': [
    'Confirm the selected root mods below. Import and load the SMM profile first when its selection differs. This updates the panel’s inventory without installing or deleting files. Unknown files remain untouched.',
    'Conferma le mod selezionate qui sotto. Importa e carica prima il profilo SMM se la selezione è diversa. Questa azione aggiorna l’inventario del pannello senza installare o eliminare file. I file sconosciuti restano invariati.',
  ],
  'games.satisfactory.mods.deleteProfileTitle': [
    'Delete this profile?',
    'Eliminare questo profilo?',
  ],
  'games.satisfactory.mods.deleteProfileHint': [
    'Only the saved selection is removed. Installed mod files are unchanged.',
    'Viene rimossa soltanto la selezione salvata. I file delle mod installate restano invariati.',
  ],
  'games.satisfactory.mods.delete': ['Delete', 'Elimina'],
  'games.satisfactory.mods.resolvedHint': [
    'Review the resolved versions before applying. Required dependencies are included.',
    'Verifica le versioni risolte prima di applicare. Le dipendenze necessarie sono incluse.',
  ],
  'games.satisfactory.mods.requiredBy': ['Required by {names}', 'Richiesta da {names}'],
  'games.satisfactory.mods.noFileChanges': [
    'No mod file changes are required.',
    'Non sono necessarie modifiche ai file delle mod.',
  ],
  'games.satisfactory.mods.change.install': ['Install', 'Installa'],
  'games.satisfactory.mods.change.update': ['Update', 'Aggiorna'],
  'games.satisfactory.mods.change.remove': ['Remove', 'Rimuovi'],
  'games.satisfactory.mods.change.enable': ['Enable', 'Abilita'],
  'games.satisfactory.mods.change.disable': ['Disable', 'Disabilita'],
  'games.satisfactory.mods.openConsole': ['Open console', 'Apri console'],
  'games.satisfactory.mods.noDescription': [
    'No description available.',
    'Nessuna descrizione disponibile.',
  ],
  'games.satisfactory.mods.exportHint': [
    'SMM resolves dependencies again when no saved resolution matches the profile and current game build.',
    'SMM risolve nuovamente le dipendenze quando non esiste una risoluzione salvata per il profilo e la build corrente del gioco.',
  ],
  'games.satisfactory.mods.includeClient': [
    'Also resolve for Windows players',
    'Risolvi anche per i giocatori Windows',
  ],
  'games.satisfactory.mods.renameProfileHint': [
    'Rename this saved profile. Its selected mods remain unchanged.',
    'Rinomina questo profilo salvato. Le mod selezionate restano invariate.',
  ],
  'games.satisfactory.mods.change.unchanged': ['Unchanged', 'Invariata'],
  'games.satisfactory.mods.inventoryWarnings': [
    'Some files could not be identified safely',
    'Alcuni file non possono essere identificati in sicurezza',
  ],
  'games.satisfactory.mods.metadataUnreadable': ['Unreadable metadata', 'Metadati non leggibili'],
  'games.satisfactory.mods.issue.unsafe_path': ['Unsafe path', 'Percorso non sicuro'],
  'games.satisfactory.mods.issue.invalid_game_version': [
    'Unreadable game version',
    'Versione del gioco non leggibile',
  ],
  'games.satisfactory.mods.issue.invalid_lockfile': [
    'Invalid mod lockfile',
    'Lockfile delle mod non valido',
  ],
  'games.satisfactory.mods.issue.unknown_directory': [
    'Unknown mod directory',
    'Cartella delle mod sconosciuta',
  ],
  'games.satisfactory.mods.issue.unknown': ['Unknown metadata', 'Metadati sconosciuti'],
};
