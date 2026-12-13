import { all, get, run, now, getSetting, setSetting } from "./db";
import { decrypt, encrypt, sha } from "./crypto";
import { TZ } from "./dates";
import { logChange } from "./ingest";

// API estable 2022-06-28: una base de datos = un data source. Notion Calendar muestra bases con propiedad Fecha.
const V = "2022-06-28";
const API = "https://api.notion.com/v1";
const token = () => { const t = getSetting("notion_token"); return t ? decrypt(t) : null; };
export const notionConnected = () => !!getSetting("notion_token") && !!getSetting("notion_db");
export const notionTokenSet = () => !!getSetting("notion_token");

async function nfetch(path: string, method = "GET", body?: unknown, retry = 0): Promise<any> {
  const r = await fetch(API + path, { method, headers: { Authorization: `Bearer ${token()}`, "Notion-Version": V, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (r.status >= 500 && retry < 5) { await new Promise((s) => setTimeout(s, 1500 * 2 ** retry)); return nfetch(path, method, body, retry + 1); }
  if (r.status === 429 && retry < 4) { await new Promise((s) => setTimeout(s, (Number(r.headers.get("retry-after")) || 1) * 1000)); return nfetch(path, method, body, retry + 1); }
  if (!r.ok) throw new Error(`Notion ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

export function saveNotionToken(t: string) { setSetting("notion_token", encrypt(t.trim())); }
export function disconnectNotion() { for (const k of ["notion_token", "notion_db", "notion_last_pull"]) setSetting(k, null); run("DELETE FROM notion_links"); }

export const SYNC_KINDS = [
  { key: "exam", label: "Exámenes", def: true }, { key: "class", label: "Clases", def: true }, { key: "delivery", label: "Entregas", def: true },
  { key: "task", label: "Tareas", def: true }, { key: "work", label: "Trabajos", def: true }, { key: "event", label: "Eventos", def: false }, { key: "announcement", label: "Anuncios", def: false },
];
export const syncPrefs = (): Record<string, boolean> => {
  const s = getSetting("notion_kinds"); const saved = s ? JSON.parse(s) : {};
  return Object.fromEntries(SYNC_KINDS.map((k) => [k.key, saved[k.key] ?? k.def]));
};

const TIPO: Record<string, string> = { exam: "Examen", class: "Clase", delivery: "Entrega", task: "Tarea", work: "Trabajo", event: "Evento", announcement: "Aviso" };
const ESTADO: Record<string, string> = { pending: "Pendiente", in_progress: "En progreso", done: "Completada" };
const ESTADO_INV = Object.fromEntries(Object.entries(ESTADO).map(([k, v]) => [v, k]));

/** Crea la base de datos intermediaria dentro de una página que el usuario compartió con la integración. */
export async function createDatabase(parentPageId: string) {
  // Idempotente: si ya hay una base configurada no se crea otra (evita bases duplicadas al pulsar Conectar varias veces)
  const existing = getSetting("notion_db"); if (existing) return existing;
  const id = parentPageId.replace(/.*([0-9a-f]{32}).*/i, "$1").replace(/-/g, "");
  const db = await nfetch("/databases", "POST", {
    parent: { type: "page_id", page_id: id }, title: [{ type: "text", text: { content: "Asistente UNI" } }],
    properties: {
      Nombre: { title: {} }, Fecha: { date: {} },
      Tipo: { select: { options: Object.values(TIPO).map((name) => ({ name })) } },
      Asignatura: { select: {} },
      Estado: { select: { options: Object.values(ESTADO).map((name) => ({ name })) } },
      Lugar: { rich_text: {} }, UID: { rich_text: {} }, Origen: { rich_text: {} }, Publicado: { date: {} },
      Modalidad: { select: { options: [{ name: "Teoría", color: "blue" }, { name: "Prácticas", color: "purple" }] } },
    },
  });
  setSetting("notion_db", db.id);
  return db.id as string;
}

export async function useExistingDatabase(dbId: string) {
  const id = dbId.replace(/.*([0-9a-f]{32}).*/i, "$1").replace(/-/g, "");
  const db = await nfetch(`/databases/${id}`);
  const need = ["Nombre", "Fecha", "UID"]; const miss = need.filter((n) => !db.properties[n]);
  if (miss.length) throw new Error(`Faltan propiedades en la base de datos: ${miss.join(", ")} (tipos: título, fecha, texto)`);
  setSetting("notion_db", db.id);
}

type Entry = { uid: string; kind: string; title: string; start: string; end?: string | null; subject?: string | null; status?: string | null; place?: string | null; origin: string; modalidad?: string | null };

/** Todas las entradas que se envían a Notion, con ID único estable (uid = tipo:id interno). */
export function collectEntries(): Entry[] {
  const prefs = syncPrefs(), out: Entry[] = [];
  const sname = (id: number | null) => (id ? get<any>("SELECT name FROM subjects WHERE id=?", id)?.name ?? null : null);
  if (prefs.exam) for (const e of all<any>("SELECT * FROM exams WHERE deleted=0 AND date IS NOT NULL"))
    out.push({ uid: `exam:${e.id}`, kind: "exam", title: e.title, start: e.time ? `${e.date}T${e.time}` : e.date, subject: sname(e.subject_id), place: e.place, origin: e.confidence });
  for (const t of all<any>("SELECT * FROM tasks WHERE deleted=0 AND due IS NOT NULL")) {
    const k = t.kind === "entrega" ? "delivery" : t.kind === "trabajo" ? "work" : "task";
    if (prefs[k]) out.push({ uid: `task:${t.id}`, kind: k, title: t.title, start: t.due, subject: sname(t.subject_id), status: t.status, origin: t.source });
  }
  for (const e of all<any>("SELECT * FROM events WHERE deleted=0")) {
    const k = e.kind === "class" ? "class" : "event";
    if (prefs[k]) out.push({ uid: `event:${e.id}`, kind: k, title: e.title, start: e.start, end: e.end, subject: sname(e.subject_id), place: e.place, origin: e.source, modalidad: e.variant === "theory" ? "Teoría" : e.variant === "practice" ? "Prácticas" : null });
  }
  // Anuncios del curso actual (los antiguos solo ensuciarían el calendario); la fecha es la de publicación
  if (prefs.announcement) for (const a of all<any>("SELECT * FROM announcements WHERE published_at>='2026-09-01' AND published_at IS NOT NULL"))
    out.push({ uid: `announcement:${a.id}`, kind: "announcement", title: a.title, start: a.published_at.slice(0, 10), subject: sname(a.subject_id), origin: `uacloud · ${a.category}` });
  return out;
}

const hashOf = (e: Entry) => sha(JSON.stringify([e.title, e.start, e.end, e.subject, e.status, e.place, e.kind, e.kind === "announcement" ? "v2-sin-calendario" : 0, e.modalidad ?? null]));
const rt = (s?: string | null) => ({ rich_text: s ? [{ text: { content: s.slice(0, 1900) } }] : [] });
const dateProp = (e: Entry) => {
  const timed = e.start.length > 10;
  return { date: { start: e.start + (timed ? ":00" : ""), ...(e.end && timed ? { end: e.end + ":00" } : {}), ...(timed ? { time_zone: TZ } : {}) } };
};
// Los anuncios NO llevan «Fecha» (así Notion Calendar no los pinta); su fecha va en «Publicado».
const props = (e: Entry) => ({
  Nombre: { title: [{ text: { content: e.title.slice(0, 200) } }] },
  ...(e.kind === "announcement" ? { Fecha: { date: null }, Publicado: { date: { start: e.start } } } : { Fecha: dateProp(e) }), Tipo: { select: { name: TIPO[e.kind] } },
  ...(e.subject ? { Asignatura: { select: { name: e.subject.replace(/,/g, " ").slice(0, 90) } } } : {}),
  ...(e.status ? { Estado: { select: { name: ESTADO[e.status] } } } : {}),
  ...(e.modalidad ? { Modalidad: { select: { name: e.modalidad } } } : {}),
  Lugar: rt(e.place), UID: rt(e.uid), Origen: rt(e.origin),
});

async function findPageByUid(dbId: string, uid: string) {
  const r = await nfetch(`/databases/${dbId}/query`, "POST", { filter: { property: "UID", rich_text: { equals: uid } }, page_size: 1 });
  return r.results[0] ?? null;
}

async function ensureSchema(dbId: string) {
  if (getSetting("notion_schema") === "3") return;
  await nfetch(`/databases/${dbId}`, "PATCH", { properties: { Publicado: { date: {} }, Modalidad: { select: { options: [{ name: "Teoría", color: "blue" }, { name: "Prácticas", color: "purple" }] } } } });
  setSetting("notion_schema", "3");
}

export async function pushToNotion() {
  const dbId = getSetting("notion_db")!; await ensureSchema(dbId);
  const stats = { created: 0, updated: 0, archived: 0, unchanged: 0 };
  const entries = collectEntries(), seen = new Set<string>();
  for (const e of entries) {
    seen.add(e.uid);
    const h = hashOf(e), link = get<any>("SELECT * FROM notion_links WHERE uid=?", e.uid);
    if (link && link.hash === h && !link.archived) { stats.unchanged++; continue; }
    // Si el enlace local se perdió, se busca por UID para no duplicar
    let pageId = link?.page_id ?? (await findPageByUid(dbId, e.uid))?.id;
    let page;
    if (pageId) { page = await nfetch(`/pages/${pageId}`, "PATCH", { properties: props(e), archived: false }); stats.updated++; }
    else { page = await nfetch("/pages", "POST", { parent: { database_id: dbId }, properties: props(e) }); stats.created++; }
    run("INSERT INTO notion_links(uid,page_id,hash,notion_edited,archived) VALUES(?,?,?,?,0) ON CONFLICT(uid) DO UPDATE SET page_id=excluded.page_id,hash=excluded.hash,notion_edited=excluded.notion_edited,archived=0", e.uid, page.id, h, page.last_edited_time);
  }
  // Elementos que ya no existen (o se desactivaron) -> archivar en Notion (recuperable desde la papelera)
  for (const l of all<any>("SELECT * FROM notion_links WHERE archived=0")) {
    if (seen.has(l.uid)) continue;
    const p = await nfetch(`/pages/${l.page_id}`, "PATCH", { archived: true });
    run("UPDATE notion_links SET archived=1, notion_edited=? WHERE uid=?", p.last_edited_time, l.uid); stats.archived++;
  }
  return stats;
}

const plain = (r: any[]) => (r ?? []).map((x) => x.plain_text).join("");

/** Notion -> app: cambios hechos en Notion (fecha, título, estado) desde nuestro último push. */
export async function pullFromNotion() {
  const dbId = getSetting("notion_db")!, stats = { applied: 0, conflicts: 0 };
  const since = getSetting("notion_last_pull");
  const filter: any = since ? { timestamp: "last_edited_time", last_edited_time: { on_or_after: since } } : undefined;
  let cursor: string | undefined;
  const started = now();
  do {
    const r = await nfetch(`/databases/${dbId}/query`, "POST", { ...(filter ? { filter } : {}), page_size: 100, start_cursor: cursor });
    for (const p of r.results as any[]) {
      if (p.archived) continue;
      const uid = plain(p.properties.UID?.rich_text); if (!uid) continue;
      const link = get<any>("SELECT * FROM notion_links WHERE uid=?", uid);
      if (!link || link.notion_edited === p.last_edited_time) continue; // nada nuevo (o es nuestro propio push)
      const [type, idS] = uid.split(":"), id = Number(idS);
      const title = plain(p.properties.Nombre?.title), d = p.properties.Fecha?.date;
      const start = d?.start ? (d.start.length > 10 ? d.start.slice(0, 16) : d.start) : null;
      const estado = p.properties.Estado?.select?.name ? ESTADO_INV[p.properties.Estado.select.name] : null;
      if (type === "task") {
        const t = get<any>("SELECT * FROM tasks WHERE id=?", id); if (!t) continue;
        if (start && start !== t.due) { logChange("task", id, t.subject_id, t.title, "due", t.due, start + " (Notion)"); run("UPDATE tasks SET due=?,updated_at=? WHERE id=?", start, now(), id); stats.applied++; }
        if (estado && estado !== t.status) { run("UPDATE tasks SET status=?,updated_at=? WHERE id=?", estado, now(), id); stats.applied++; }
      } else if (type === "event") {
        const e = get<any>("SELECT * FROM events WHERE id=?", id); if (!e) continue;
        if (start && start !== e.start) { logChange("event", id, e.subject_id, e.title, "start", e.start, start + " (Notion)"); run("UPDATE events SET start=?,end=?,updated_at=? WHERE id=?", start, d?.end ? d.end.slice(0, 16) : e.end, now(), id); stats.applied++; }
      } else if (type === "exam") {
        const e = get<any>("SELECT * FROM exams WHERE id=?", id); if (!e || !start) continue;
        const [dd, tt] = start.split("T");
        if (dd !== e.date || (tt ?? null) !== (e.time ?? null)) {
          const { addClaim, recomputeExam } = await import("./ingest");
          addClaim(id, e.subject_id, "date", dd, { type: "manual", id: null, title: "Editado en Notion" }, undefined, "confirmed");
          if (tt) addClaim(id, e.subject_id, "time", tt, { type: "manual", id: null, title: "Editado en Notion" }, undefined, "confirmed");
          recomputeExam(id); stats.applied++;
        }
      }
      // tras aplicar, el hash local debe reflejar el nuevo estado para que el próximo push no lo revierta
      run("UPDATE notion_links SET notion_edited=?, hash=NULL WHERE uid=?", p.last_edited_time, uid);
    }
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  setSetting("notion_last_pull", started);
  return stats;
}

const gl = globalThis as unknown as { __notionLock?: Promise<unknown> };

/** Sincroniza con Notion. Las llamadas se encolan: nunca hay dos sincronizaciones a la vez (evita páginas duplicadas). */
export function syncNotion() {
  const run1 = async () => {
    if (!notionConnected()) throw new Error("Notion no está conectado");
    const pulled = await pullFromNotion();   // primero lo que cambió en Notion
    const pushed = await pushToNotion();     // luego el estado de la app
    run("INSERT INTO sync_log(target,at,ok,message) VALUES('notion',?,1,?)", now(), JSON.stringify({ pulled, pushed }));
    return { pulled, pushed };
  };
  const p = (gl.__notionLock ?? Promise.resolve()).catch(() => {}).then(run1);
  gl.__notionLock = p;
  return p;
}
