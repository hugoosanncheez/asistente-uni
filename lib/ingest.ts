import { all, get, run, now, getSetting } from "./db";
import { sha } from "./crypto";
import { extract, type Extraction } from "./ai";
import { fmtDate, today, daysUntil, termOf } from "./dates";
import { parseIcs } from "./ics";
import { isHiddenSubject } from "./pause";

export const COLORS = ["#4f7cff", "#e5484d", "#f5a524", "#30a46c", "#8e4ec6", "#12a594", "#d6409f", "#978365", "#0091ff", "#e54666"];
export const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

// Notificaciones: por defecto SOLO las de exámenes (avisos 3/2/1 días, examen nuevo y cambios de fecha/temario)
export const NOTIFY_KINDS: Record<string, string> = { reminder: "Avisos de examen (3, 2 y 1 día antes)", exam: "Examen nuevo detectado", exam_change: "Cambio de fecha o temario de un examen", class: "Clases (1 h, 30 min y 10 min antes)", task_daily: "Recordatorio diario de tareas (solo las que lo tengan activado)",
  task: "Tareas nuevas", announcement: "Anuncios nuevos", change: "Otros cambios (horario, tareas)" };
export const DEFAULT_NOTIFY = ["reminder", "exam", "exam_change", "class", "task_daily"];
export const notifyEnabled = (kind: string) => { const s = getSetting("notify_kinds"); return (s ? (JSON.parse(s) as string[]) : DEFAULT_NOTIFY).includes(kind); };

export function notify(kind: string, title: string, body: string, link?: string) {
  if (kind !== "system" && !notifyEnabled(kind)) return;
  run("INSERT INTO notifications(kind,title,body,link,created_at) VALUES(?,?,?,?,?)", kind, title, body, link ?? null, now());
  import("./push").then((m) => m.sendPush(title, body, link ?? "/")).catch(() => {}); // y al móvil
}
export function logChange(entity: string, id: number, subjectId: number | null, label: string, field: string, old: unknown, nw: unknown) {
  run("INSERT INTO changes(entity,entity_id,subject_id,label,field,old,new,at) VALUES(?,?,?,?,?,?,?,?)", entity, id, subjectId, label, field, old == null ? null : String(old), nw == null ? null : String(nw), now());
}

// ---------- Asignaturas ----------
export function createSubject(name: string, o: { code?: string; uacloud_id?: string; teacher?: string; source?: string } = {}) {
  const n = get<{ c: number }>("SELECT COUNT(*) c FROM subjects")!.c;
  return run("INSERT INTO subjects(name,code,uacloud_id,teacher,color,source,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
    name.trim(), o.code ?? null, o.uacloud_id ?? null, o.teacher ?? null, COLORS[n % COLORS.length], o.source ?? "manual", now(), now()).id;
}

export function findSubject(name?: string | null, code?: string | null): number | null {
  if (!name && !code) return null;
  const x = norm(name ?? "");
  const subs = all<any>("SELECT id,name,code FROM subjects");
  if (code) { const byCode = subs.find((s) => s.code && norm(s.code) === norm(code)); if (byCode) return byCode.id; }
  const exact = subs.find((s) => norm(s.name) === x);
  if (exact) return exact.id;
  if (code) return null; // con código distinto no se hace coincidencia parcial ("Matemáticas I" vs "II")
  // coincidencia parcial por palabras completas, solo si es única
  const hits = subs.filter((s) => { const n = norm(s.name); return x.length >= 4 && n.length >= 4 && (` ${x} `.includes(` ${n} `) || ` ${n} `.includes(` ${x} `)); });
  return hits.length === 1 ? hits[0].id : null;
}

export function cleanSubjectTitle(summary: string) {
  // Formato UA: "Introducción Al Márketing (22002)\n Clase Teórica"
  const m = summary.replace(/\\n/g, "\n").match(/^\s*(.*?)\s*\((\d{4,6})\)\s*(?:\n\s*(.*))?$/s);
  if (m) {
    const t = m[3] ?? "";
    const type = /ordenador/i.test(t) ? "Prácticas ordenador" : /pr[aá]ctic|taller/i.test(t) ? "Prácticas" : /te[oó]ric/i.test(t) ? "Teoría" : t.trim();
    return { name: m[1].trim(), code: m[2], type };
  }
  const code = summary.match(/^\s*(\d{4,6})\s*[-–:]?\s*/)?.[1];
  let name = summary.replace(/^\s*\d{4,6}\s*[-–:]?\s*/, "").split(/\s[-–|]\s|\(/)[0].trim();
  if (!name) name = summary.trim();
  return { name, code, type: "" };
}

export function ensureSubject(name: string, code?: string | null, source = "ics") {
  return findSubject(name, code) ?? createSubject(name, { code: code ?? undefined, source });
}

// ---------- Mi horario (15:00-21:00): se ignora lo que solo mencione horas fuera de él ----------
export const scheduleWindow = () => { try { return { start: 15, end: 21, ...JSON.parse(getSetting("schedule_window") ?? "{}") } as { start: number; end: number }; } catch { return { start: 15, end: 21 }; } };
const hourOf = (h: string, m?: string) => +h + (m ? +m / 60 : 0);
/** Horas que menciona un texto (p. ej. «a las 13:00», «17'00h», «12 h») */
export function mentionedHours(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\b(\d{1,2})\s*(?:[:.']\s*(\d{2}))?\s*(?:h\b|horas?\b)/gi)) out.push(hourOf(m[1], m[2]));
  for (const m of text.matchAll(/\ba las (\d{1,2})(?:\s*[:.']\s*(\d{2}))?/gi)) out.push(hourOf(m[1], m[2]));
  return out.filter((x) => x >= 0 && x < 24);
}
/** true si el texto menciona horas y NINGUNA cae dentro de mi horario */
export function outsideSchedule(text: string): boolean {
  const hs = mentionedHours(text), w = scheduleWindow();
  return hs.length > 0 && !hs.some((h) => h >= w.start && h <= w.end);
}

// ---------- Mi grupo: se ignora lo que mencione un grupo distinto al mío ----------
/** true si el texto menciona «grupo N» y ninguno de los grupos mencionados es el mío para esa asignatura */
export function isOtherGroup(subjectId: number | null | undefined, text: string): boolean {
  if (!subjectId) return false;
  const mine = get<any>("SELECT grp FROM subjects WHERE id=?", subjectId)?.grp;
  if (!mine) return false;
  const mentioned = [...text.matchAll(/grupos?\s*(?:n[º°o.]*\s*)?(\d+(?:\s*(?:,|y|e|\/|-)\s*\d+)*)/gi)].flatMap((m) => m[1].match(/\d+/g) ?? []);
  if (!mentioned.length) return false;
  const mineSet = mine.split(/[,\s]+/).filter(Boolean);
  return !mentioned.some((g) => mineSet.includes(g));
}

/** Elimina lo ya guardado que sea de otros grupos (tras cambiar «mi grupo»). Devuelve cuántos elementos. */
export function purgeOtherGroups(): number {
  let n = 0;
  const chk = (rows: any[], table: string, soft: boolean, text: (r: any) => string) => { for (const r of rows) if (isOtherGroup(r.subject_id, text(r))) { run(soft ? `UPDATE ${table} SET deleted=1 WHERE id=?` : `DELETE FROM ${table} WHERE id=?`, r.id); n++; } };
  chk(all("SELECT * FROM announcements"), "announcements", false, (r) => `${r.title} ${r.body}`);
  chk(all("SELECT * FROM documents"), "documents", false, (r) => `${r.title} ${r.text ?? ""}`);
  chk(all("SELECT * FROM tasks WHERE deleted=0"), "tasks", true, (r) => `${r.title} ${r.description ?? ""}`);
  chk(all("SELECT * FROM events WHERE deleted=0"), "events", true, (r) => `${r.title} ${r.description ?? ""}`);
  return n;
}

// ---------- Upserts genéricos con detección de cambios ----------
type Fields = Record<string, string | number | null>;

function upsert(table: "tasks" | "events" | "announcements" | "documents", entity: string, source: string, sourceId: string,
  f: Fields, track: string[], label: string, notifyNew?: (id: number) => void): { id: number; created: boolean; changed: boolean } {
  if (isOtherGroup(f.subject_id as number | null, `${f.title ?? ""} ${f.body ?? f.description ?? f.text ?? ""}`)) return { id: 0, created: false, changed: false };
  if (!(table === "events" && f.kind === "class") && isHiddenSubject(f.subject_id as number | null)) return { id: 0, created: false, changed: false }; // cuatrimestre en pausa
  const ex = get<any>(`SELECT * FROM ${table} WHERE source=? AND source_id=?`, source, sourceId);
  if (!ex) {
    const cols = Object.keys(f);
    const id = run(`INSERT INTO ${table}(${cols.join(",")},source,source_id,created_at,updated_at) VALUES(${cols.map(() => "?").join(",")},?,?,?,?)`,
      ...cols.map((c) => f[c]), source, sourceId, now(), now()).id;
    notifyNew?.(id);
    return { id, created: true, changed: false };
  }
  let changed = false;
  const sets: string[] = [], vals: (string | number | null)[] = [];
  for (const c of Object.keys(f)) {
    if ((ex[c] ?? null) !== (f[c] ?? null)) {
      // los campos que edita el usuario (estado, prioridad, tiempo) no se pisan en sincronizaciones
      if (["status", "priority", "est_minutes", "read"].includes(c)) continue;
      sets.push(`${c}=?`); vals.push(f[c]);
      if (track.includes(c)) { logChange(entity, ex.id, (f.subject_id as number) ?? ex.subject_id, label, c, ex[c], f[c]); changed = true; }
    }
  }
  if (ex.deleted) { sets.push("deleted=0"); changed = true; }
  if (sets.length) run(`UPDATE ${table} SET ${sets.join(",")},updated_at=? WHERE id=?`, ...vals, now(), ex.id);
  return { id: ex.id, created: false, changed };
}

export function upsertTask(source: string, sourceId: string, f: { subject_id: number | null; title: string; description?: string | null; due?: string | null; kind?: string; uacloud_url?: string | null; confidence?: string }) {
  const r = upsert("tasks", "task", source, sourceId, {
    subject_id: f.subject_id, title: f.title, description: f.description ?? null, due: f.due ?? null, kind: f.kind ?? "tarea",
    uacloud_url: f.uacloud_url ?? null, confidence: f.confidence ?? "confirmed",
  }, ["due", "title"], f.title, (id) => notify("task", "Nueva tarea", `${f.title}${f.due ? " · " + fmtDate(f.due) : ""}`, "/tasks"));
  if (r.changed && f.due) notify("change", "Cambio en una tarea", `${f.title}: ${fmtDate(f.due)}`, "/tasks");
  return r;
}

export function upsertEvent(source: string, sourceId: string, f: { subject_id: number | null; kind: string; title: string; start: string; end?: string | null; place?: string | null; description?: string | null; variant?: string | null }) {
  const r = upsert("events", "event", source, sourceId, {
    subject_id: f.subject_id, kind: f.kind, title: f.title, start: f.start, end: f.end ?? null, place: f.place ?? null, description: f.description ?? null, variant: f.variant ?? null,
  }, ["start", "end", "place"], f.title);
  if (r.changed && f.kind === "class") notify("change", "Cambio de horario", `${f.title} → ${fmtDate(f.start)} ${f.start.slice(11, 16)}${f.place ? " · " + f.place : ""}`, "/schedule");
  return r;
}

export function upsertAnnouncement(source: string, sourceId: string, f: { subject_id: number | null; title: string; body: string; published_at?: string | null; url?: string | null; category?: string; summary?: string | null }) {
  return upsert("announcements", "announcement", source, sourceId, {
    subject_id: f.subject_id, title: f.title, body: f.body, published_at: f.published_at ?? now(), url: f.url ?? null,
    category: f.category ?? "general", summary: f.summary ?? null,
  }, ["body"], f.title);
}

export function upsertDocument(source: string, sourceId: string, f: { subject_id: number | null; title: string; kind?: string; text?: string | null; url?: string | null }) {
  return upsert("documents", "document", source, sourceId, {
    subject_id: f.subject_id, title: f.title, kind: f.kind ?? "documento", text: f.text ?? null, url: f.url ?? null,
  }, ["text"], f.title);
}

// ---------- Exámenes y afirmaciones (claims) ----------
export function ensureTopic(subjectId: number, number: number, title?: string) {
  const ex = get<any>("SELECT id,title FROM topics WHERE subject_id=? AND number=?", subjectId, number);
  if (!ex) return run("INSERT INTO topics(subject_id,number,title,source,created_at,updated_at) VALUES(?,?,?,?,?,?)", subjectId, number, title ?? `Tema ${number}`, title ? "ai" : "claim", now(), now()).id;
  if (title && /^Tema \d+$/.test(ex.title)) run("UPDATE topics SET title=?,updated_at=? WHERE id=?", title, now(), ex.id);
  return ex.id;
}

export function addClaim(examId: number, subjectId: number, kind: string, value: string, src: { type: string; id: number | null; title: string }, quote?: string, confidence = "ai") {
  const dup = get("SELECT id FROM claims WHERE exam_id=? AND kind=? AND value=? AND src_type=? AND IFNULL(src_id,0)=IFNULL(?,0)", examId, kind, value, src.type, src.id);
  if (dup) return false;
  run("INSERT INTO claims(subject_id,exam_id,kind,value,quote,src_type,src_id,src_title,confidence,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
    subjectId, examId, kind, value, quote ?? null, src.type, src.id, src.title, confidence, now());
  return true;
}

export function examTopicNumbers(examId: number): { numbers: number[]; conflicts: number[] } {
  const cl = all<any>("SELECT kind,value FROM claims WHERE exam_id=? AND kind IN ('topic_in','topic_out')", examId);
  const inn = new Set(cl.filter((c) => c.kind === "topic_in").map((c) => +c.value));
  const out = new Set(cl.filter((c) => c.kind === "topic_out").map((c) => +c.value));
  const conflicts = [...inn].filter((n) => out.has(n));
  // un tema en conflicto se muestra (por prudencia) pero marcado
  return { numbers: [...inn].sort((a, b) => a - b), conflicts: conflicts.sort((a, b) => a - b) };
}

export function recomputeExam(examId: number) {
  const ex = get<any>("SELECT e.*, s.name sname FROM exams e JOIN subjects s ON s.id=e.subject_id WHERE e.id=?", examId);
  if (!ex) return;
  const claims = all<any>("SELECT * FROM claims WHERE exam_id=? ORDER BY created_at, id", examId);
  const latest = (kind: string) => {
    const manual = claims.filter((c) => c.kind === kind && c.src_type === "manual").pop();
    return manual ?? claims.filter((c) => c.kind === kind).pop();
  };
  const dateC = latest("date"), timeC = latest("time"), placeC = latest("place"), kindC = latest("kind");
  const manualDate = claims.some((c) => c.kind === "date" && c.src_type === "manual");
  const distinctDates = new Set(claims.filter((c) => c.kind === "date" && (!manualDate || c.src_type === "manual")).map((c) => c.value));
  const topics = examTopicNumbers(examId);
  const conflict = distinctDates.size > 1 || topics.conflicts.length > 0 ? 1 : 0;
  const structured = claims.some((c) => ["manual", "ics", "moodle", "guia"].includes(String(c.src_type).split(":")[0]) && c.kind === "date");
  const date = dateC?.value ?? null;
  const confidence = conflict || !date ? "needs_review" : structured ? "confirmed" : "ai";
  const kind = kindC?.value ?? ex.kind ?? "Examen";
  if (ex.date && date && ex.date !== date) {
    logChange("exam", examId, ex.subject_id, `${ex.sname} · ${kind}`, "date", ex.date, date);
    notify("exam_change", `Cambio de fecha: ${ex.sname}`, `${fmtDate(ex.date)} → ${fmtDate(date)}`, "/exams");
  }
  const oldTopics = ex.topics_cache as string | undefined; void oldTopics;
  run("UPDATE exams SET date=?,time=?,place=?,kind=?,title=?,conflict=?,confidence=?,updated_at=? WHERE id=?",
    date, timeC?.value ?? null, placeC?.value ?? null, kind, `${ex.sname} · ${kind}`, conflict, confidence, now(), examId);
  for (const n of topics.numbers) ensureTopic(ex.subject_id, n);
}

function pickExam(subjectId: number, kind?: string | null, date?: string | null) {
  const list = all<any>("SELECT * FROM exams WHERE subject_id=? AND deleted=0", subjectId);
  if (!list.length) return null;
  const same = list.filter((e) => !kind || !e.kind || norm(e.kind) === norm(kind));
  const pool = same.length ? same : list.length === 1 && !kind ? list : [];
  if (!pool.length) return null;
  if (date) pool.sort((a, b) => Math.abs(daysUntil(a.date ?? date, date)) - Math.abs(daysUntil(b.date ?? date, date)));
  // un examen con fecha muy distinta (más de 45 días) es otro examen, no un cambio de fecha del mismo
  if (date && pool[0].date && Math.abs(daysUntil(pool[0].date, date)) > 45) return null;
  return pool[0];
}

export function createExam(subjectId: number, kind?: string | null) {
  const s = get<any>("SELECT name FROM subjects WHERE id=?", subjectId)!;
  const id = run("INSERT INTO exams(subject_id,title,kind,source,created_at,updated_at) VALUES(?,?,?,?,?,?)", subjectId, `${s.name} · ${kind || "Examen"}`, kind || "Examen", "claims", now(), now()).id;
  notify("exam", `Nuevo examen: ${s.name}`, "Detectado automáticamente; revisa fecha y temario.", "/exams");
  return id;
}

export type Src = { type: string; id: number | null; title: string };

export function applyExtraction(ex: Extraction, ctx: { subjectId: number | null; src: Src; confidence?: string }) {
  const stats = { exams: 0, tasks: 0, topics: 0, skipped: 0 };
  for (const e of ex.exams) {
    const sid = (e.subject ? findSubject(e.subject) : null) ?? ctx.subjectId;
    if (!sid || isHiddenSubject(sid)) { stats.skipped++; continue; }
    if (e.date && e.date < today()) { stats.skipped++; continue; } // examen ya pasado: no se guarda
    let id = pickExam(sid, e.kind, e.date)?.id;
    // examen fuera de mi horario (15-21): no se crea, pero si ya lo tengo guardado se sigue actualizando
    if (!id && e.time && outsideSchedule(`a las ${e.time} h`)) { stats.skipped++; continue; }
    if (!id) {
      if (!e.date && !e.topics_in.length) { stats.skipped++; continue; } // solo temario sin examen conocido
      id = createExam(sid, e.kind);
    }
    const conf = ctx.confidence ?? "ai";
    const before = examTopicNumbers(id).numbers.join();
    if (e.date) addClaim(id, sid, "date", e.date, ctx.src, e.quote, conf);
    if (e.time) addClaim(id, sid, "time", e.time, ctx.src, e.quote, conf);
    if (e.place) addClaim(id, sid, "place", e.place, ctx.src, e.quote, conf);
    if (e.kind) addClaim(id, sid, "kind", e.kind, ctx.src, e.quote, conf);
    for (const n of e.topics_in) addClaim(id, sid, "topic_in", String(n), ctx.src, e.quote, conf);
    for (const n of e.topics_out) addClaim(id, sid, "topic_out", String(n), ctx.src, e.quote, conf);
    recomputeExam(id);
    const after = examTopicNumbers(id).numbers.join();
    if (before && after !== before) {
      const s = get<any>("SELECT name FROM subjects WHERE id=?", sid)!;
      logChange("exam", id, sid, `${s.name} · temario`, "topics", before, after);
      notify("exam_change", `Cambio de temario: ${s.name}`, `Temas ${before} → ${after}`, "/exams");
    }
    stats.exams++;
  }
  for (const t of ex.tasks) {
    const sid = (t.subject ? findSubject(t.subject) : null) ?? ctx.subjectId;
    const similar = all<any>("SELECT id FROM tasks WHERE deleted=0 AND IFNULL(subject_id,0)=IFNULL(?,0) AND (due=? OR due IS NULL OR ?  IS NULL)", sid, t.due ?? null, t.due ?? null)
      .find((r) => norm(get<any>("SELECT title FROM tasks WHERE id=?", r.id)!.title) === norm(t.title));
    if (similar) continue;
    upsertTask("ai", sha(`${ctx.src.type}:${ctx.src.id}:${t.title}`), { subject_id: sid, title: t.title, description: t.description ?? t.quote, due: t.due ?? null, kind: t.kind ?? "tarea", confidence: "ai" });
    stats.tasks++;
  }
  if (ctx.subjectId) for (const s of ex.syllabus) { ensureTopic(ctx.subjectId, s.number, s.title); stats.topics++; }
  return stats;
}

// ---------- Entrada de texto (anuncios / documentos) ----------
export async function ingestText(o: {
  kind: "announcement" | "document"; subjectId: number | null; title: string; text: string; url?: string | null;
  publishedAt?: string | null; source?: string; sourceId?: string; docKind?: string; confidence?: string;
}) {
  if (isHiddenSubject(o.subjectId)) return { id: 0, created: false, changed: false, stats: null, by: null };
  if (isOtherGroup(o.subjectId, `${o.title} ${o.text}`)) return { id: 0, created: false, changed: false, stats: null, by: null };
  const source = o.source ?? "manual";
  const sourceId = o.sourceId ?? sha(o.kind + o.title + o.text);
  const subj = o.subjectId ? get<any>("SELECT name FROM subjects WHERE id=?", o.subjectId) : undefined;
  const existing = get<any>(`SELECT * FROM ${o.kind === "announcement" ? "announcements" : "documents"} WHERE source=? AND source_id=?`, source, sourceId);
  const unchanged = existing && (existing.body ?? existing.text) === o.text;
  const ex = unchanged ? null : await extract(o.text, { subject: subj?.name, title: o.title });
  let r;
  if (o.kind === "announcement") {
    r = upsertAnnouncement(source, sourceId, { subject_id: o.subjectId, title: o.title, body: o.text, published_at: o.publishedAt, url: o.url, category: ex?.category ?? existing?.category, summary: ex?.summary ?? existing?.summary });
    if (r.created && (ex?.category === "important"))
      notify("announcement", `Aviso importante${subj ? " · " + subj.name : ""}`, o.title, "/announcements");
    else if (r.created) notify("announcement", `Nuevo anuncio${subj ? " · " + subj.name : ""}`, o.title, "/announcements");
  } else {
    r = upsertDocument(source, sourceId, { subject_id: o.subjectId, title: o.title, kind: o.docKind, text: o.text, url: o.url });
  }
  const stats = ex ? applyExtraction(ex, { subjectId: o.subjectId, src: { type: o.kind, id: r.id, title: o.title }, confidence: o.confidence }) : null;
  return { ...r, stats, by: ex?.by ?? null };
}

// ---------- ICS ----------
export function importIcs(text: string, mode: "schedule" | "calendar", source = "ics") {
  const events = parseIcs(text);
  const seen = new Set<string>();
  let created = 0, changed = 0;
  for (const e of events) {
    const { name, code, type } = cleanSubjectTitle(e.summary);
    const fromExamCal = /examen|evalua/i.test(`${e.categories ?? ""} ${source}`) && mode === "calendar";
    const examLike = fromExamCal || /\b(examen|prueba|parcial|convocatoria)\b/i.test(e.summary);
    const examKind = /evalua/i.test(`${e.categories ?? ""} ${source}`) ? "Evaluación" : "Examen oficial";
    const taskLike = /\b(entrega|vence|vencimiento|due|tarea|cuestionario)\b/i.test(e.summary) && mode === "calendar";
    const sid = mode === "schedule" ? ensureSubject(name, code, source) : findSubject(name, code) ?? findSubject(e.description ?? "") ?? null;
    const sourceId = e.uid;
    seen.add(sourceId);
    if (mode === "schedule" && sid) run("UPDATE subjects SET term=? WHERE id=? AND term IS NULL", termOf(e.start), sid);
    if (examLike && e.start.slice(0, 10) < today()) continue; // un examen ya pasado no se vuelve a crear
    if (examLike && sid && !isHiddenSubject(sid)) {
      const src: Src = { type: source, id: null, title: e.summary };
      // mismo examen = misma asignatura y misma fecha (p. ej. ya detectado en un anuncio); si no, uno nuevo (no se pisa un control o parcial distinto)
      const same = all<any>("SELECT id FROM exams WHERE subject_id=? AND date=? AND deleted=0", sid, e.start.slice(0, 10))[0] ?? pickExam(sid, examKind, e.start.slice(0, 10));
      const id = same?.id ?? createExam(sid, examKind);
      addClaim(id, sid, "date", e.start.slice(0, 10), src, e.summary, "confirmed");
      addClaim(id, sid, "kind", examKind, src, e.summary, "confirmed");
      if (!e.allDay) addClaim(id, sid, "time", e.start.slice(11, 16), src, e.summary, "confirmed");
      if (e.location) addClaim(id, sid, "place", e.location, src, e.summary, "confirmed");
      recomputeExam(id); created++;
    } else if (taskLike) {
      const r = upsertTask(source, sourceId, { subject_id: sid, title: e.summary, description: e.description, due: e.allDay ? e.start : e.start });
      r.created ? created++ : r.changed && changed++;
    } else {
      const r = upsertEvent(source, sourceId, { subject_id: sid, kind: mode === "schedule" ? "class" : "event", title: mode === "schedule" ? name : e.summary, start: e.start, end: e.end, place: e.location, description: e.description, variant: mode === "schedule" ? (/te[oó]r/i.test(type) ? "theory" : type ? "practice" : null) : null });
      r.created ? created++ : r.changed && changed++;
    }
  }
  // eventos futuros que desaparecieron del snapshot -> eliminados
  let removed = 0;
  const kind = mode === "schedule" ? "class" : "event";
  for (const row of all<any>("SELECT id,source_id,title,subject_id FROM events WHERE source=? AND kind=? AND deleted=0 AND start>=?", source, kind, today())) {
    if (!seen.has(row.source_id)) { run("UPDATE events SET deleted=1,updated_at=? WHERE id=?", now(), row.id); logChange("event", row.id, row.subject_id, row.title, "deleted", "activo", "eliminado"); removed++; }
  }
  return { total: events.length, created, changed, removed };
}
