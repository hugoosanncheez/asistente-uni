import { getSetting, setSetting } from "./db";
import { decrypt, encrypt, sha } from "./crypto";
import { ensureSubject, ingestText, upsertTask, upsertDocument, upsertEvent, findSubject } from "./ingest";
import { utcToLocal } from "./dates";

export const moodleConnected = () => !!getSetting("moodle_url") && !!getSetting("moodle_token");
export function saveMoodle(url: string, token: string) {
  const u = new URL(url); if (u.protocol !== "https:") throw new Error("La URL de Moodle debe ser https");
  setSetting("moodle_url", u.origin + u.pathname.replace(/\/$/, "")); setSetting("moodle_token", encrypt(token.trim()));
}
export function disconnectMoodle() { setSetting("moodle_url", null); setSetting("moodle_token", null); }

async function ws(fn: string, params: Record<string, string | number> = {}) {
  const url = getSetting("moodle_url")!, token = decrypt(getSetting("moodle_token")!);
  const body = new URLSearchParams({ wstoken: token, wsfunction: fn, moodlewsrestformat: "json", ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
  const r = await fetch(`${url}/webservice/rest/server.php`, { method: "POST", body });
  const j = await r.json();
  if (j?.exception) throw new Error(`Moodle: ${j.message ?? j.exception}`);
  return j;
}
const strip = (h: string) => (h ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/**
 * Sincroniza vía servicios web OFICIALES de Moodle con tu token personal (Preferencias > Seguridad > Claves de servicio).
 * Solo lectura. Depende de que la UA habilite el servicio web móvil para estudiantes.
 */
export async function syncMoodle() {
  const info = await ws("core_webservice_get_site_info");
  const courses: any[] = await ws("core_enrol_get_users_courses", { userid: info.userid });
  const base = getSetting("moodle_url")!;
  let tasks = 0, anns = 0, docs = 0;
  const map = new Map<number, number>();
  for (const c of courses) map.set(c.id, ensureSubject(c.fullname, c.shortname, "moodle"));
  const ids = courses.map((c) => c.id);
  if (ids.length) {
    const p = Object.fromEntries(ids.map((id, i) => [`courseids[${i}]`, id]));
    try {
      const a = await ws("mod_assign_get_assignments", p);
      for (const co of a.courses ?? []) for (const as of co.assignments ?? [])
        { upsertTask("moodle", `assign:${as.id}`, { subject_id: map.get(co.id) ?? null, title: as.name, description: strip(as.intro).slice(0, 1500), due: as.duedate ? utcToLocal(new Date(as.duedate * 1000)) : null, kind: "entrega", uacloud_url: `${base}/mod/assign/view.php?id=${as.cmid}` }); tasks++; }
    } catch (e) { console.warn("[moodle] assignments:", (e as Error).message); }
    try {
      const f = await ws("mod_forum_get_forums_by_courses", p);
      for (const forum of (f as any[]).filter((x) => x.type === "news")) {
        const d = await ws("mod_forum_get_forum_discussions", { forumid: forum.id, perpage: 20 });
        for (const disc of d.discussions ?? []) {
          await ingestText({ kind: "announcement", subjectId: map.get(forum.course) ?? null, title: disc.name, text: strip(disc.message), source: "moodle", sourceId: `disc:${disc.id}`, publishedAt: utcToLocal(new Date(disc.timemodified * 1000)), url: `${base}/mod/forum/discuss.php?d=${disc.discussion}` });
          anns++;
        }
      }
    } catch (e) { console.warn("[moodle] foros:", (e as Error).message); }
    for (const c of courses) {
      try {
        const secs = await ws("core_course_get_contents", { courseid: c.id });
        for (const s of secs) for (const m of s.modules ?? []) for (const file of m.contents ?? [])
          if (file.type === "file" && /\.(pdf|pptx?|docx?|txt)$/i.test(file.filename)) {
            upsertDocument("moodle", `file:${c.id}:${m.id}:${file.filename}`, { subject_id: map.get(c.id) ?? null, title: file.filename, kind: s.name, url: file.fileurl?.replace("/webservice", "") }); docs++;
          }
      } catch { /* curso sin acceso a contenidos */ }
    }
    try {
      const ev = await ws("core_calendar_get_calendar_upcoming_view");
      for (const e of ev.events ?? []) if (e.eventtype === "course" || e.eventtype === "user")
        upsertEvent("moodle", `ev:${e.id}`, { subject_id: e.course?.id ? map.get(e.course.id) ?? null : null, kind: "event", title: e.name, start: utcToLocal(new Date(e.timestart * 1000)), description: strip(e.description) });
    } catch { /* opcional */ }
  }
  void findSubject; void sha;
  return { courses: courses.length, tasks, anns, docs };
}
