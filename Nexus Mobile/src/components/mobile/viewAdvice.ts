export type ViewAccount = 'native' | 'local' | 'pending' | 'signed-in'

/** Only describes a denial. View access always comes from the control client. */
export function viewAdvice(account: ViewAccount, reason: string | null, label: string) {
  if (reason === 'VIEW_UNAVAILABLE') return {
    action: 'dismiss', message: 'Dieser Bereich ist in dieser Version nicht verfügbar.',
  }
  // Native workspace access and Control have separate sessions. Repeating
  // workspace sign-in cannot unlock a view and may replace a valid connection.
  if (account === 'native') return {
    action: 'alternative',
    message: 'Diese Version von Nexus Mobile kann den Zugriff auf ' + label + ' nicht prüfen. Eine Cloud-Verbindung allein schaltet den Bereich nicht frei.',
  }
  if (account === 'pending') return {
    action: 'account',
    message: 'Die Freigabe für dieses Gerät steht noch aus. In deinem Nexus-Konto siehst du den aktuellen Status.',
  }
  if (account === 'local') return {
    action: 'account',
    message: 'Du arbeitest lokal. Melde dich bei Nexus an, damit wir den Zugriff für dein Konto prüfen können.',
  }
  if (reason === 'OFFLINE_FREE_TIER_BLOCKED') return {
    action: 'retry', message: 'Nexus ist nicht erreichbar. Prüfe deine Internetverbindung und versuche es noch einmal.',
  }
  if (reason === 'ACCESS_UNAVAILABLE' ||
      (reason?.startsWith('VIEW_VALIDATION_') && !reason.startsWith('VIEW_VALIDATION_HTTP_4'))) return {
    action: 'retry', message: 'Der Zugriff konnte gerade nicht geprüft werden. Versuche es in einem Moment erneut.',
  }
  return {
    action: 'account', message: 'Dein Konto hat derzeit keinen Zugriff auf diesen Bereich. Prüfe deine Anmeldung und deinen Tarif.',
  }
}
