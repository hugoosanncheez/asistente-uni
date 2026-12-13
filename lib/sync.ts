import { getSetting, setSetting, run, now } from "./db";
import { decrypt, encrypt } from "./crypto";
import { importIcs } from "./ingest";
import { moodleConnected, syncMoodle } from "./moodle";
import { notionConnected, syncNotion } from "./notion";
import { googleCalendarConnected, pushToGoogleCalendar } from "./google-calendar";
import { checkExamReminders } from "./reminders";

let running = false;

// La URL del calendario (p. ej. Moodle) lleva un token personal: se guarda cifrada (AES-256-GCM) como el resto de secretos.
export function setIcsUrl(url: string) { setSetting("ics_url", encrypt(url)); }
export function getIcsUrl(): string | null {
  const v = getSetting("ics_url"); if (!v) return null;
  if (!v.startsWith("v1.")) { setIcsUrl(v); return v; } // migra valores antiguos en claro
  return decrypt(v);
}

export async function icsFromUrl(url: string) {
  const u = new URL(url.replace(/^webcal:/, "https:"));
  if (u.protocol !== "https:") throw new Error("La URL del calendario debe ser https");
  const r = await fetch(u, { redirect: "follow" });
  if (!r.ok) throw new Error(`Calendario ${r.status}`);
  return r.text();
}

/** Sincronización completa: fuentes (ICS URL, Moodle) -> app -> Notion. Cada paso es independiente. */
export async function syncAll() {
  if (running) return { skipped: true } as const;
  running = true;
  const res: Record<string, unknown> = {};
  const step = async (name: string, f: () => Promise<unknown>) => {
    try { res[name] = await f(); run("INSERT INTO sync_log(target,at,ok,message) VALUES(?,?,1,?)", name, now(), JSON.stringify(res[name])); }
    catch (e) { res[name] = { error: (e as Error).message }; run("INSERT INTO sync_log(target,at,ok,message) VALUES(?,?,0,?)", name, now(), (e as Error).message); }
  };
  try {
    const ics = getIcsUrl(), mode = (getSetting("ics_mode") as "schedule" | "calendar") ?? "schedule";
    if (ics) await step("ics", async () => importIcs(await icsFromUrl(ics), mode, "ics:url"));
    if (moodleConnected()) await step("moodle", syncMoodle);
    if (notionConnected()) await step("notion", syncNotion);
    if (googleCalendarConnected()) await step("google_calendar", pushToGoogleCalendar);
    setSetting("last_sync", now());
    try { checkExamReminders(); } catch { /* los avisos nunca deben romper la sincronización */ }
  } finally { running = false; }
  return res;
}
