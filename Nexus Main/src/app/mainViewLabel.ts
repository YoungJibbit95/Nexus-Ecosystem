// Localize visible navigation only. Keep the shared manifest IDs and search aliases stable.
const names: Record<string, string> = {
  calendar: "Kalender", notes: "Notizen", tasks: "Aufgaben", reminders: "Erinnerungen",
  files: "Dateien", settings: "Einstellungen", info: "Handbuch",
};

export function mainViewLabel(id: string, fallback: string) {
  return names[id] ?? fallback;
}
