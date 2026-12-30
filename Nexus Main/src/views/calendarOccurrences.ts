import type { PlanningEvent } from "@nexus/core/planning/domain";

// Project the half-open interval onto visible local calendar days. Adding a civil
// day rather than 24 hours preserves midnight at daylight-saving boundaries.
export function calendarOccurrences(events: readonly PlanningEvent[], days: readonly Date[]) {
  const result: { event: PlanningEvent; date: Date }[] = [];
  if (!days.length || !events.length) return result;
  const midnight = (day: Date, offset = 0) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset);
  const first = midnight(days[0]).getTime();
  const limit = midnight(days[days.length - 1], 1).getTime();
  for (const event of events) {
    const start = Date.parse(event.start);
    const end = Date.parse(event.end);
    if (!(start < end && start < limit && end > first)) continue;
    let date = new Date(Math.max(start, first));
    while (date.getTime() < Math.min(end, limit)) {
      result.push({ event, date });
      date = midnight(date, 1);
    }
  }
  return result;
}
