// Keep the error type independent of the runtime so startup can recognize
// contention without loading reminder storage before workspace selection.
export class ReminderOwnerBusyError extends Error {
  constructor() {
    super('Nexus verwaltet die Erinnerungen für diesen Workspace in einem anderen Tab oder Fenster. Schließe ihn dort und versuche es hier erneut.')
    this.name = 'ReminderOwnerBusyError'
  }
}
