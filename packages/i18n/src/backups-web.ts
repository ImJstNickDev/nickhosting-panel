export const backupsWebMessages: Record<string, readonly [string, string]> = {
  'games.satisfactory.schedule.checkpoint': [
    'Satisfactory recovery point',
    'Punto di ripristino Satisfactory',
  ],
  'games.satisfactory.schedule.stopEmpty': [
    'Satisfactory stop when empty',
    'Arresta Satisfactory se vuoto',
  ],
  'games.satisfactory.schedule.restartEmpty': [
    'Satisfactory restart when empty',
    'Riavvia Satisfactory se vuoto',
  ],
  'automation.maintenanceSaveKept': [
    'A safety save was verified before the final player check.',
    'Un salvataggio di sicurezza è stato verificato prima del controllo finale dei giocatori.',
  ],
  'automation.reason.maintenance_inactive': [
    'Skipped because the server was not running.',
    'Operazione saltata perché il server era spento.',
  ],
  'automation.reason.players_connected': [
    'Skipped because players were connected.',
    'Operazione saltata perché erano presenti giocatori.',
  ],
  'automation.reason.occupancy_unknown': [
    'Skipped because the player count could not be verified.',
    'Operazione saltata perché non è stato possibile verificare il numero di giocatori.',
  ],
  'backup.verify.action': ['Verify recovery point', 'Verifica punto di ripristino'],
  'backup.verify.pending': ['Checking the backup archive…', 'Verifica dell’archivio in corso…'],
  'backup.verify.verified': [
    'Archive integrity and checkpoint contents verified.',
    'Integrità dell’archivio e contenuto del checkpoint verificati.',
  ],
  'backup.verify.incomplete': [
    'Archive integrity verified. Some world headers use an unsupported version.',
    'Integrità dell’archivio verificata. Alcuni mondi usano una versione di intestazione non supportata.',
  ],
  'backup.verify.unsupported-format': [
    'This archive format is unsupported. Wings tar.gz archives can be verified.',
    'Il formato di questo archivio non è supportato. La verifica supporta gli archivi tar.gz di Wings.',
  ],
  'backup.verify.unsupported-checksum': [
    'This backup uses an unsupported checksum.',
    'Questo backup usa un checksum non supportato.',
  ],
  'backup.verify.checksum-mismatch': [
    'The downloaded archive does not match the provider checksum or size.',
    'Il checksum o la dimensione dell’archivio scaricato differisce dai dati del provider.',
  ],
  'backup.verify.invalid-archive': [
    'The archive contains invalid, duplicate or unsafe entries, or cannot be extracted.',
    'L’archivio contiene voci non valide, duplicate o non sicure, oppure non può essere estratto.',
  ],
  'backup.verify.inventory-mismatch': [
    'The extracted files differ from the checkpoint inventory.',
    'I file estratti differiscono dall’inventario del checkpoint.',
  ],
  'backup.verify.invalid-save': [
    'A world save has a damaged header.',
    'Un salvataggio contiene un’intestazione danneggiata.',
  ],
  'backup.verify.limit-exceeded': [
    'The archive exceeds the file verification limits.',
    'L’archivio supera i limiti di verifica dei file.',
  ],
  'backup.verify.totals': [
    '{files} files · {size} · {headers} world headers verified',
    '{files} file · {size} · {headers} intestazioni di mondi verificate',
  ],
  'backup.verify.scope': [
    'The check uses an isolated extraction. Starting a world requires an in-game test.',
    'La verifica usa una copia estratta in isolamento. L’avvio di un mondo richiede una prova in gioco.',
  ],
  'backup.contents': ['Backup contents', 'Contenuto del backup'],
  'games.satisfactory.recovery.preset.pre-upgrade': [
    'Protected pre-upgrade game data',
    'Dati di gioco protetti prima di un aggiornamento',
  ],
  'backup.whenEmpty': [
    'Skip this backup if players are connected or occupancy cannot be verified',
    'Salta il backup se ci sono giocatori connessi o se il conteggio non è verificabile',
  ],
  'backup.skip.players_connected': [
    'Backup skipped because players were connected.',
    'Backup saltato perché erano presenti giocatori.',
  ],
  'backup.skip.occupancy_unknown': [
    'Backup skipped because the player count could not be verified.',
    'Backup saltato perché non è stato possibile verificare il numero di giocatori.',
  ],
  'backup.minAgeDays': [
    'Minimum age before removal (days)',
    'Età minima prima della rimozione (giorni)',
  ],
  'backup.fullContents': ['All server files', 'Tutti i file del server'],
  'backup.observed': ['Observed before backup', 'Osservato prima del backup'],
  'backup.gameBuild': [
    'Steam build at capture (binaries excluded)',
    'Build Steam al backup (binari esclusi)',
  ],
  'backup.categorySize': ['{count} files · {size}', '{count} file · {size}'],
  'backup.modVersions': ['Versions in the mod lockfile', 'Versioni nel lockfile delle mod'],
  'backup.presetRestore': [
    'Restore {name} over matching files. Other files stay in place.',
    'Ripristina {name} sovrascrivendo i file corrispondenti. Gli altri file restano al loro posto.',
  ],
  'games.satisfactory.recovery.preset.game-data': [
    'Satisfactory game data',
    'Dati di gioco di Satisfactory',
  ],
  'games.satisfactory.recovery.preset.worlds': ['World saves', 'Salvataggi dei mondi'],
  'games.satisfactory.recovery.preset.blueprints': ['Blueprints', 'Blueprint'],
  'games.satisfactory.recovery.preset.settings': [
    'Game and mod settings',
    'Impostazioni del gioco e delle mod',
  ],
  'games.satisfactory.recovery.preset.mods': ['Installed mod files', 'File delle mod installate'],
  'games.satisfactory.recovery.preset.other': ['Other save data', 'Altri dati di salvataggio'],
  'backup.integrationDefault': ['Game default', 'Impostazione del gioco'],
  'backup.scheduleStopWarning': [
    'Offline backups may temporarily stop the server. Restart depends on available resources.',
    'I backup a server spento possono arrestare temporaneamente il server. Il riavvio dipende dalle risorse disponibili.',
  ],
  'backup.retention': ['Remove older automatic backups', 'Elimina i backup automatici precedenti'],
  'backup.keepLast': ['Successful backups to keep', 'Backup riusciti da conservare'],
  'backup.retentionHelp': [
    'Only successful automatic backups from this schedule are removed. Locked backups are retained.',
    'Vengono eliminati solo i backup automatici riusciti di questa pianificazione. I backup bloccati vengono conservati.',
  ],
  'backup.defaultName': ['Backup · {date}', 'Backup · {date}'],
  'backup.saved': ['The backup was saved.', 'Il backup è stato salvato.'],
  'backup.resumeFailed': [
    'Server restart failed. Open the operation for details.',
    'Riavvio del server non riuscito. Apri l’operazione per i dettagli.',
  ],
  'backup.resumeSkipped': [
    'The server was not restarted. Open the operation to check why.',
    'Il server non è stato riavviato. Apri l’operazione per verificarne il motivo.',
  ],
  'backup.cleanupFailed': [
    'The server may still have backup preparation settings applied. Open the operation before continuing.',
    'Il server potrebbe mantenere le impostazioni applicate per preparare il backup. Apri l’operazione prima di continuare.',
  ],
  'backup.retentionFailed': [
    'Older backups could not be removed. Check the operation and available backup slots.',
    'Impossibile eliminare i backup precedenti. Controlla l’operazione e gli spazi di backup disponibili.',
  ],
  'backup.quota': ['{used} / {limit} backups', '{used} / {limit} backup'],
  'backup.refresh': ['Refresh backups', 'Aggiorna backup'],
  'backup.full': [
    'Backup limit reached. Delete a backup to free a slot.',
    'Limite di backup raggiunto. Elimina un backup per liberare uno spazio.',
  ],
  'backup.emptyHelp': [
    'Save a copy of your server files before making changes.',
    'Salva una copia dei file del server prima di modificarli.',
  ],
  'backup.name': ['Name (optional)', 'Nome (facoltativo)'],
  'backup.automaticName': ['Automatic name', 'Nome automatico'],
  'backup.serverDuring': ['Server during backup', 'Server durante il backup'],
  'backup.offline': ['Stop for the backup', 'Arresta durante il backup'],
  'backup.offlineHelp': [
    'Players will disconnect. Restart afterward depends on available resources.',
    'I giocatori verranno disconnessi. Il riavvio al termine del backup dipende dalle risorse disponibili.',
  ],
  'backup.live': ['Keep running', 'Mantieni in esecuzione'],
  'backup.liveHelp': [
    'Files can change during the backup. The copy may be inconsistent.',
    'I file possono cambiare durante il backup. La copia potrebbe non essere coerente.',
  ],
  'backup.protect': [
    'Lock this backup against deletion',
    'Blocca questo backup per impedirne l’eliminazione',
  ],
  'backup.advanced': ['Advanced options', 'Opzioni avanzate'],
  'backup.excluded': ['Excluded files', 'File esclusi'],
  'backup.excludedHelp': [
    'One relative path or pattern per line. These files will not be included in this backup.',
    'Un percorso relativo o un pattern per riga. Questi file non saranno inclusi nel backup.',
  ],
  'backup.createOperation': ['Backup', 'Backup'],
  'backup.restoreOperation': ['Restore', 'Ripristino'],
  'backup.locked': ['Locked', 'Bloccato'],
  'backup.rename': ['Rename {name}', 'Rinomina {name}'],
  'backup.download': ['Download {name}', 'Scarica {name}'],
  'backup.restore': ['Restore {name}', 'Ripristina {name}'],
  'backup.lock': ['Lock {name}', 'Blocca {name}'],
  'backup.unlock': ['Unlock {name}', 'Sblocca {name}'],
  'backup.delete': ['Delete {name}', 'Elimina {name}'],
  'backup.unlockToDelete': [
    'Unlock this backup before deleting it',
    'Sblocca il backup prima di eliminarlo',
  ],
  'backup.operationBusy': [
    'Wait for the current operation to finish',
    'Attendi il termine dell’operazione in corso',
  ],
  'backup.deleteTitle': ['Delete backup?', 'Eliminare il backup?'],
  'backup.deleteHelp': [
    'This copy will be permanently deleted. Current server files will remain unchanged.',
    'Questa copia verrà eliminata definitivamente. I file attuali del server non verranno modificati.',
  ],
  'backup.renameTitle': ['Rename backup', 'Rinomina backup'],
  'backup.restoreAction': ['Restore', 'Ripristina'],
  'backup.restoreFiles': ['Existing files', 'File esistenti'],
  'backup.replace': ['Replace all files', 'Sostituisci tutti i file'],
  'backup.replaceHelp': [
    'Delete current server files, then restore the backup.',
    'Elimina i file attuali del server, poi ripristina il backup.',
  ],
  'backup.preserve': ['Keep extra files', 'Mantieni i file aggiuntivi'],
  'backup.preserveHelp': [
    'Overwrite matching files. Keep files that are not in the backup.',
    'Sovrascrivi i file con lo stesso percorso. Mantieni quelli non presenti nel backup.',
  ],
  'backup.beforeRestore': [
    'Back up current files before restoring',
    'Esegui un backup dei file attuali prima del ripristino',
  ],
  'backup.beforeRestoreFull': [
    'Free a backup slot to save the current files first.',
    'Libera uno spazio di backup per salvare prima i file attuali.',
  ],
  'backup.restoreStopped': [
    'The server will stay stopped after restoring.',
    'Il server rimarrà arrestato dopo il ripristino.',
  ],
};
