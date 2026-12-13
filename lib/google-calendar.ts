import { all, getSetting, now, run, setSetting } from "./db";
import { decrypt, encrypt, sha } from "./crypto";

const CLIENT_ID = () => process.env.GOOGLE_CALENDAR_CLIENT_ID;
const CLIENT_SECRET = () => process.env.GOOGLE_CALENDAR_CLIENT_SECRET;
const REDIRECT_URI = () => process.env.GOOGLE_CALENDAR_REDIRECT_URI || "http://127.0.0.1:3100/api/google-calendar/callback";
// calendar.events: lee y escribe eventos (clases, exámenes y tareas) sin pedir permiso sobre el resto de la cuenta de Google.
const SCOPES = "https://www.googleapis.com/auth/calendar.events";

export const googleCalendarConfigured = () => !!CLIENT_ID() && !!CLIENT_SECRET();
export const googleCalendarConnected = () => !!getSetting("google_calendar_refresh_token");

export function authorizeUrl(state: string) {
  const p = new URLSearchParams({
    client_id: CLIENT_ID()!, response_type: "code", redirect_uri: REDIRECT_URI(), scope: SCOPES, state,
    access_type: "offline", prompt: "consent",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

async function tokenRequest(body: Record<string, string>) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLIENT_ID()!, client_secret: CLIENT_SECRET()!, ...body }),
  });
  if (!r.ok) throw new Error(`Google token ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

export async function exchangeCode(code: string) {
  const j = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: REDIRECT_URI() });
  if (!j.refresh_token) throw new Error("Google no devolvió refresh token (revoca el acceso en https://myaccount.google.com/permissions y vuelve a conectar)");
  setSetting("google_calendar_refresh_token", encrypt(j.refresh_token));
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
}

export function disconnectGoogleCalendar() {
  setSetting("google_calendar_refresh_token", null);
  cached = null;
}

let cached: { token: string; exp: number } | null = null;

async function accessToken(): Promise<string | null> {
  const rt = getSetting("google_calendar_refresh_token");
  if (!rt) return null;
  if (cached && cached.exp > Date.now()) return cached.token;
  const j = await tokenRequest({ grant_type: "refresh_token", refresh_token: decrypt(rt) });
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
  return cached.token;
}

export type CalendarEvent = {
  id: string; title: string; start: string; end: string | null; allDay: boolean; location: string | null;
};

/** Próximos eventos del calendario principal de Google, ordenados por inicio. */
export async function getUpcomingEvents(maxResults = 10): Promise<CalendarEvent[]> {
  const token = await accessToken();
  if (!token) return [];
  const p = new URLSearchParams({
    timeMin: new Date().toISOString(), maxResults: String(maxResults), singleEvents: "true", orderBy: "startTime",
  });
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${p}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!r.ok) throw new Error(`Google Calendar API ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  return (j.items ?? []).map((e: any) => ({
    id: e.id,
    title: e.summary ?? "(sin título)",
    start: e.start?.dateTime ?? e.start?.date,
    end: e.end?.dateTime ?? e.end?.date ?? null,
    allDay: !e.start?.dateTime,
    location: e.location ?? null,
  }));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Reintenta una vez tras una breve espera si Google responde 403/429 (límite de ritmo de la API). */
async function gfetch(path: string, init?: RequestInit): Promise<any> {
  const token = await accessToken();
  if (!token) throw new Error("Google Calendar no conectado");
  const doFetch = () => fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    ...init, headers: { "content-type": "application/json", ...init?.headers, authorization: `Bearer ${token}` },
  });
  let r = await doFetch();
  if (r.status === 403 || r.status === 429) { await sleep(2000); r = await doFetch(); }
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Google Calendar API ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

/** Suma horas a un "YYYY-MM-DD[THH:MM]" sin depender de la zona horaria del proceso. */
function plusHours(dt: string, hours: number): string {
  const [datePart, timePart] = dt.split("T");
  const [y, mo, da] = datePart.split("-").map(Number);
  const [hh, mi] = (timePart ?? "00:00").split(":").map(Number);
  const d = new Date(Date.UTC(y, mo - 1, da, hh, mi) + hours * 3600000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** Google exige RFC3339 con segundos: "YYYY-MM-DDTHH:MM" no vale, hace falta "...:00". */
const withSeconds = (dt: string) => (dt.length === 16 ? `${dt}:00` : dt);

type GTime = { date?: string; dateTime?: string; timeZone?: string };
type ExportItem = { entity: string; entityId: number; summary: string; location?: string | null; start: GTime; end: GTime; colorId?: string };

/** IDs de color de Google Calendar: 11 = Tomate (rojo) exámenes, 9 = Arándano (azul oscuro) clases, 7 = Pavo real (azul clarito) tareas, 10 = Albahaca (verde) festivos. */
const EXAM_COLOR_ID = "11";
const CLASS_COLOR_ID = "9";
const TASK_COLOR_ID = "7";
const HOLIDAY_COLOR_ID = "10";
const HOLIDAY_SOURCE = "ics:calendario_festivos.ics";

/** Algunos eventos (festivos) y tareas son de todo el día ("YYYY-MM-DD" sin hora): Google los quiere como `date`, no `dateTime`. */
const toGTime = (v: string): GTime => (v.includes("T") ? { dateTime: withSeconds(v), timeZone: "Europe/Madrid" } : { date: v });

/** Clases, exámenes y tareas pendientes de la app, listos para exportar a Google Calendar. */
function collectExportItems(): ExportItem[] {
  const items: ExportItem[] = [];
  for (const e of all<any>("SELECT id,title,start,end,place,source FROM events WHERE deleted=0")) {
    const start = toGTime(e.start);
    const end = e.end ? toGTime(e.end) : start.dateTime ? { dateTime: withSeconds(plusHours(e.start, 1)), timeZone: "Europe/Madrid" } : start;
    const colorId = e.source === HOLIDAY_SOURCE ? HOLIDAY_COLOR_ID : CLASS_COLOR_ID;
    items.push({ entity: "event", entityId: e.id, summary: e.title, location: e.place, start, end, colorId });
  }
  for (const e of all<any>("SELECT id,title,date,time,place FROM exams WHERE deleted=0 AND date IS NOT NULL")) {
    const summary = `📝 ${e.title}`;
    if (e.time) {
      const start = `${e.date}T${e.time}`;
      items.push({ entity: "exam", entityId: e.id, summary, location: e.place, start: { dateTime: withSeconds(start), timeZone: "Europe/Madrid" }, end: { dateTime: withSeconds(plusHours(start, 2)), timeZone: "Europe/Madrid" }, colorId: EXAM_COLOR_ID });
    } else {
      items.push({ entity: "exam", entityId: e.id, summary, location: e.place, start: { date: e.date }, end: { date: e.date }, colorId: EXAM_COLOR_ID });
    }
  }
  for (const t of all<any>("SELECT id,title,due FROM tasks WHERE deleted=0 AND due IS NOT NULL AND status!='done'")) {
    const start = toGTime(t.due);
    const end = start.dateTime ? { dateTime: withSeconds(plusHours(t.due, 1)), timeZone: "Europe/Madrid" } : start;
    items.push({ entity: "task", entityId: t.id, summary: `✅ ${t.title}`, start, end, colorId: TASK_COLOR_ID });
  }
  return items;
}

export type PushResult = { created: number; updated: number; deleted: number; skipped: number; errors: number };

/**
 * Exporta clases, exámenes y tareas pendientes a Google Calendar (calendario "primary").
 * Cada elemento se identifica por entidad+id en `gcal_sync`: se crea una vez, se actualiza si cambia
 * (comparando un hash de su contenido) y se borra de Google cuando desaparece de la app (completado/eliminado).
 */
export async function pushToGoogleCalendar(): Promise<PushResult> {
  const res: PushResult = { created: 0, updated: 0, deleted: 0, skipped: 0, errors: 0 };
  if (!googleCalendarConnected()) return res;
  const items = collectExportItems();
  const existing = all<{ entity: string; entity_id: number; google_event_id: string; hash: string }>("SELECT entity, entity_id, google_event_id, hash FROM gcal_sync");
  const existingMap = new Map(existing.map((e) => [`${e.entity}:${e.entity_id}`, e]));
  const seen = new Set<string>();

  for (const it of items) {
    const key = `${it.entity}:${it.entityId}`;
    seen.add(key);
    const hash = sha(JSON.stringify([it.summary, it.location ?? null, it.start, it.end, it.colorId ?? null]));
    const prev = existingMap.get(key);
    if (prev && prev.hash === hash) { res.skipped++; continue; }
    const body = JSON.stringify({ summary: it.summary, location: it.location || undefined, start: it.start, end: it.end, colorId: it.colorId });
    try {
      if (prev) {
        await gfetch(`/calendars/primary/events/${prev.google_event_id}`, { method: "PATCH", body });
        run("UPDATE gcal_sync SET hash=?, updated_at=? WHERE entity=? AND entity_id=?", hash, now(), it.entity, it.entityId);
        res.updated++;
      } else {
        const j = await gfetch(`/calendars/primary/events`, { method: "POST", body });
        run("INSERT OR REPLACE INTO gcal_sync(entity, entity_id, google_event_id, hash, updated_at) VALUES(?,?,?,?,?)", it.entity, it.entityId, j.id, hash, now());
        res.created++;
      }
    } catch { res.errors++; }
    await sleep(80);
  }

  for (const e of existing) {
    if (seen.has(`${e.entity}:${e.entity_id}`)) continue;
    try { await gfetch(`/calendars/primary/events/${e.google_event_id}`, { method: "DELETE" }); } catch { /* puede que ya se borrara a mano en Google */ }
    await sleep(80);
    run("DELETE FROM gcal_sync WHERE entity=? AND entity_id=?", e.entity, e.entity_id);
    res.deleted++;
  }
  return res;
}
