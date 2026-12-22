/** Heads-ups before you ask: when to leave for events with a place (drive time plus a buffer, with weather if it
 *  matters), and a reminder the evening before early or important events. Pure: the phone supplies events, drive
 *  minutes and the forecast, and schedules what this returns as local notifications. */
export type HeadsUpEvent = { id: string; title: string; start: number; allDay?: boolean; location?: string };
export type Forecast = { rainChance?: number; tempF?: number; snow?: boolean } | null;
export type HeadsUp = { key: string; at: number; title: string; body: string };

const IMPORTANT = /\b(range|qual(ification)?|training|court|hearing|exam|test|inspection|interview|flight|appointment|dentist|doctor|surgery|evaluation|board|ceremony|deposition)\b/i;
const BUFFER_MIN = 10;
const clock = (ms: number) => { const d = new Date(ms); let h = d.getHours(); const m = d.getMinutes(); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return `${h}:${String(m).padStart(2, '0')} ${ap}`; };

/** One line about the weather, only when it changes what you do. */
export function weatherNote(f: Forecast): string {
  if (!f) return '';
  if (f.snow) return 'Snow is likely, so allow extra time.';
  if ((f.rainChance ?? 0) >= 50) return `Rain is likely (${Math.round(f.rainChance!)}%), so bring a jacket.`;
  if (f.tempF !== undefined && f.tempF <= 32) return `It'll be about ${Math.round(f.tempF)}°F, so dress warm.`;
  if (f.tempF !== undefined && f.tempF >= 95) return `It'll be about ${Math.round(f.tempF)}°F, so bring water.`;
  return '';
}

export function planHeadsUps(events: HeadsUpEvent[], drive: Record<string, number | null>, weather: Record<string, Forecast>, now: number, eveningHour = 20): HeadsUp[] {
  const out: HeadsUp[] = [];
  const horizon = now + 36 * 3600000;
  for (const e of events) {
    if (!e.title || !Number.isFinite(e.start) || e.start <= now || e.start > now + 48 * 3600000) continue;
    const mins = drive[e.id];
    if (!e.allDay && e.location && typeof mins === 'number' && mins > 0 && mins < 600) {
      const at = e.start - (mins + BUFFER_MIN) * 60000;
      if (at > now + 60000 && at <= horizon) {
        const w = weatherNote(weather[e.id] ?? null);
        out.push({ key: `leave:${e.id}:${e.start}`, at, title: `Leave by ${clock(at)} for ${e.title}`,
          body: `${e.title} at ${clock(e.start)}${e.location ? `, ${e.location}` : ''}. About ${Math.round(mins)} min drive (no live traffic), plus ${BUFFER_MIN} min to spare.${w ? ' ' + w : ''}` });
      }
    }
    const start = new Date(e.start);
    const early = !e.allDay && start.getHours() < 10;
    if (early || IMPORTANT.test(e.title)) {
      const eve = new Date(start); eve.setDate(eve.getDate() - 1); eve.setHours(eveningHour, 0, 0, 0);
      if (eve.getTime() > now + 60000 && eve.getTime() <= horizon) {
        out.push({ key: `eve:${e.id}:${e.start}`, at: eve.getTime(), title: `Tomorrow: ${e.title}`,
          body: `${e.allDay ? 'All day' : clock(e.start)}${e.location ? ` at ${e.location}` : ''}. Anything to get ready tonight?` });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, 20);
}
