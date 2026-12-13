import { utcToLocal } from "./dates";

export type IcsEvent = { uid: string; summary: string; start: string; end?: string; location?: string; description?: string; allDay: boolean; categories?: string };

function unfold(t: string) { return t.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n"); }
const unesc = (s: string) => s.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");

function parseDt(val: string, params: string): { s: string; allDay: boolean } {
  const m = val.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return { s: val, allDay: false };
  if (!m[4]) return { s: `${m[1]}-${m[2]}-${m[3]}`, allDay: true };
  if (m[7]) return { s: utcToLocal(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]))), allDay: false };
  return { s: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`, allDay: false }; // TZID/flotante: se asume hora local
}

const addWeeks = (s: string, w: number) => {
  const d = new Date(s.length > 10 ? s + ":00" : s + "T00:00:00"); d.setDate(d.getDate() + 7 * w);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` + (s.length > 10 ? `T${p(d.getHours())}:${p(d.getMinutes())}` : "");
};

export function parseIcs(text: string): IcsEvent[] {
  const lines = unfold(text);
  const events: IcsEvent[] = [];
  let cur: Record<string, { v: string; p: string }> | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { cur = {}; continue; }
    if (line === "END:VEVENT" && cur) {
      const st = cur.DTSTART ? parseDt(cur.DTSTART.v, cur.DTSTART.p) : null;
      if (st) {
        const en = cur.DTEND ? parseDt(cur.DTEND.v, cur.DTEND.p) : null;
        const base: IcsEvent = {
          uid: cur.UID?.v ?? `${cur.SUMMARY?.v}-${st.s}`, summary: unesc(cur.SUMMARY?.v ?? "(sin título)"),
          start: st.s, end: en?.s, location: cur.LOCATION ? unesc(cur.LOCATION.v) : undefined,
          description: cur.DESCRIPTION ? unesc(cur.DESCRIPTION.v) : undefined, allDay: st.allDay, categories: cur.CATEGORIES?.v,
        };
        const rr = cur.RRULE?.v;
        if (rr && /FREQ=WEEKLY/.test(rr)) {
          const count = +(rr.match(/COUNT=(\d+)/)?.[1] ?? 0);
          const until = rr.match(/UNTIL=(\d{4})(\d{2})(\d{2})/);
          const untilS = until ? `${until[1]}-${until[2]}-${until[3]}` : null;
          const n = count || 60;
          for (let i = 0; i < n; i++) {
            const s = i ? addWeeks(st.s, i) : st.s;
            if (untilS && s.slice(0, 10) > untilS) break;
            events.push({ ...base, uid: `${base.uid}#${s}`, start: s, end: base.end ? addWeeks(base.end, i) : undefined });
          }
        } else events.push(base);
      }
      cur = null; continue;
    }
    if (!cur) continue;
    const i = line.indexOf(":"); if (i < 0) continue;
    const [name, ...params] = line.slice(0, i).split(";");
    cur[name.toUpperCase()] = { v: line.slice(i + 1), p: params.join(";") };
  }
  return events;
}
