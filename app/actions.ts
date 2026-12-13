"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { all, get, run, now, getSetting, setSetting, wipeAllData } from "@/lib/db";
import { requireAuth, hasPassword, setAppPassword, startSession, endSession, checkPassword, authDisabled } from "@/lib/auth";
import { ingestText, importIcs, createSubject, addClaim, recomputeExam, createExam, ensureTopic, upsertTask, findSubject, purgeOtherGroups, NOTIFY_KINDS } from "@/lib/ingest";
import { icsFromUrl, syncAll, setIcsUrl } from "@/lib/sync";
import { saveMoodle, disconnectMoodle } from "@/lib/moodle";
import { authorizeUrl, disconnectSpotify as dropSpotifySetting } from "@/lib/spotify";
import { authorizeUrl as googleCalendarAuthorizeUrl, disconnectGoogleCalendar } from "@/lib/google-calendar";
import { cookies } from "next/headers";
import crypto from "node:crypto";
import { saveNotionToken, disconnectNotion, createDatabase, useExistingDatabase, SYNC_KINDS, syncNotion } from "@/lib/notion";
import { sha } from "@/lib/crypto";
import { ymd, addDays } from "@/lib/dates";
import { reflowAfterDone, undoReflow } from "@/lib/studyplan";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const n = (f: FormData, k: string) => (s(f, k) ? Number(s(f, k)) : null);
const back = (path: string, msg?: string, kind: "ok" | "err" = "ok"): never => {
  revalidatePath("/", "layout");
  redirect(msg ? `${path}${path.includes("?") ? "&" : "?"}msg=${encodeURIComponent(msg)}&k=${kind}` : path);
};
const guard = async () => { await requireAuth(); };
const wrap = async (path: string, f: () => Promise<string | void> | string | void) => {
  await guard();
  let msg: string | void = undefined, err: string | null = null;
  try { msg = await f(); } catch (e) { err = (e as Error).message; }
  return err ? back(path, err, "err") : back(path, msg || undefined);
};

// ---------- Acceso ----------
export async function login(f: FormData) {
  const pw = s(f, "password");
  if (!hasPassword()) {
    if (pw.length < 10) return back("/login", "La contraseña debe tener al menos 10 caracteres", "err");
    if (pw !== s(f, "password2")) return back("/login", "Las contraseñas no coinciden", "err");
    setAppPassword(pw); await startSession(); return redirect("/");
  }
  const r = checkPassword(pw);
  if (!r.ok) return back("/login", r.wait ? `Demasiados intentos. Espera ${r.wait}s` : "Contraseña incorrecta", "err");
  await startSession(); redirect("/");
}
export async function disableLogin(f: FormData) {
  await wrap("/settings", async () => {
    if (!(await authDisabled()) && hasPassword() && !checkPassword(s(f, "password")).ok) throw new Error("Contraseña incorrecta: no se ha quitado la protección");
    setSetting("auth_disabled", "1"); return "Acceso sin contraseña activado. Úsalo solo con el servidor limitado a este Mac.";
  });
}
export async function enableLogin(f: FormData) {
  await wrap("/settings", async () => {
    if (s(f, "password").length < 10) throw new Error("La contraseña debe tener al menos 10 caracteres");
    setAppPassword(s(f, "password")); setSetting("auth_disabled", "0"); await startSession(); return "Contraseña activada";
  });
}
export async function logout() { await endSession(); redirect("/login"); }

// ---------- Asignaturas ----------
export async function addSubject(f: FormData) {
  await wrap("/subjects", () => { if (!s(f, "name")) throw new Error("Falta el nombre"); const id = createSubject(s(f, "name"), { code: s(f, "code") || undefined, teacher: s(f, "teacher") || undefined }); if (n(f, "term")) run("UPDATE subjects SET term=? WHERE id=?", n(f, "term"), id); return "Asignatura creada"; });
}
export async function updateSubject(f: FormData) {
  const id = n(f, "id")!;
  await wrap(s(f, "back") || `/subjects/${id}`, () => { run("UPDATE subjects SET teacher=?,info=?,term=?,grp=?,credits=COALESCE(?,credits),has_practices=?,updated_at=? WHERE id=?", s(f, "teacher") || null, s(f, "info") || null, n(f, "term"), s(f, "grp") || null, f.has("credits") ? num(s(f, "credits")) : null, f.has("has_practices") ? 1 : 0, now(), id); const gone = purgeOtherGroups(); return gone ? `Guardado. Se quitaron ${gone} elemento(s) de otros grupos` : "Guardado"; });
}
export async function deleteSubject(f: FormData) { await wrap("/subjects", () => { run("DELETE FROM subjects WHERE id=?", n(f, "id")!); return "Asignatura eliminada"; }); }

// ---------- Tareas ----------
export async function addTask(f: FormData) {
  await wrap("/tasks", () => {
    if (!s(f, "title")) throw new Error("Falta el nombre");
    const due = s(f, "due") ? s(f, "due") + (s(f, "time") ? "T" + s(f, "time") : "") : null;
    const r = upsertTask("manual", sha(String(Date.now()) + s(f, "title")), { subject_id: n(f, "subject_id"), title: s(f, "title"), description: s(f, "description"), due, kind: s(f, "kind") || "tarea" });
    if (["asignatura", "uni"].includes(s(f, "area"))) run("UPDATE tasks SET area=? WHERE id=?", s(f, "area"), (r as any).id);
    return "Tarea creada";
  });
}
export async function updateTask(f: FormData) {
  const id = n(f, "id")!;
  await wrap(s(f, "back") || "/tasks", () => {
    const ex = get<any>("SELECT * FROM tasks WHERE id=?", id)!;
    const due = f.has("due") ? (s(f, "due") || null) : ex.due;
    if (["asignatura", "uni"].includes(s(f, "area"))) run("UPDATE tasks SET area=? WHERE id=?", s(f, "area"), id);
    if (f.has("edit")) run("UPDATE tasks SET auto_postpone=? WHERE id=?", f.has("postpone") ? 1 : 0, id);
    run("UPDATE tasks SET status=?,priority=?,est_minutes=?,due=?,doc_url=?,daily_reminder=?,updated_at=? WHERE id=?", s(f, "status") || ex.status, n(f, "priority") ?? ex.priority, f.has("est_minutes") ? n(f, "est_minutes") : ex.est_minutes, due, f.has("doc_url") ? s(f, "doc_url") || null : ex.doc_url, f.has("daily") ? (/^\d\d:\d\d$/.test(s(f, "daily")) ? s(f, "daily") : null) : ex.daily_reminder, now(), id);
  });
}
/** ✖ «hoy no la hice»: pasa al día siguiente y se queda en modo «posponer cada día» hasta que se marque como hecha. */
export async function missTask(f: FormData) {
  await wrap(s(f, "back") || "/tasks", () => {
    const t = get<any>("SELECT * FROM tasks WHERE id=?", n(f, "id")!); if (!t) return;
    const hoy = ymd(new Date()), cur = t.due ? t.due.slice(0, 10) : hoy;
    const due = cur <= hoy ? addDays(hoy, 1) + t.due?.slice(10) : t.due; // si ya vence más adelante, no se adelanta
    run("UPDATE tasks SET status='pending',auto_postpone=1,due=?,updated_at=? WHERE id=?", due ?? addDays(hoy, 1), now(), t.id);
    return cur <= hoy ? `Pospuesta a mañana: ${t.title}` : `Anotado: «${t.title}» sigue pendiente (vence ${cur})`;
  });
}
export async function deleteTask(f: FormData) { await wrap("/tasks", () => { run("UPDATE tasks SET deleted=1,updated_at=? WHERE id=?", now(), n(f, "id")!); }); }

// ---------- Temario y exámenes ----------
export async function setTopicStatus(f: FormData) {
  await wrap(s(f, "back") || "/syllabus", () => { run("UPDATE topics SET status=?,updated_at=? WHERE id=?", s(f, "status"), now(), n(f, "id")!); });
}
export async function deleteTopic(f: FormData) {
  await wrap(s(f, "back") || "/syllabus", () => {
    const t = get<any>("SELECT * FROM topics WHERE id=?", n(f, "id")!); if (!t) return;
    // también se quitan las afirmaciones de exámenes que lo citaban; si no, el tema reaparecería solo al recalcular
    const exams = all<any>("SELECT id FROM exams WHERE subject_id=?", t.subject_id);
    for (const e of exams) { run("DELETE FROM claims WHERE exam_id=? AND kind IN ('topic_in','topic_out') AND value=?", e.id, String(t.number)); recomputeExam(e.id); }
    run("DELETE FROM topics WHERE id=?", t.id);
    return `Quitado: Tema ${t.number}${/^Tema \d+$/.test(t.title) ? "" : " · " + t.title}`;
  });
}
export async function renameTopic(f: FormData) {
  await wrap(s(f, "back") || "/syllabus", () => { if (!s(f, "title")) throw new Error("El nombre no puede estar vacío"); run("UPDATE topics SET title=?,updated_at=? WHERE id=?", s(f, "title"), now(), n(f, "id")!); return "Renombrado"; });
}
export async function addTopic(f: FormData) {
  const sid = n(f, "subject_id")!;
  await wrap(s(f, "back") || "/syllabus", () => { const num = n(f, "number") ?? (get<any>("SELECT MAX(number) m FROM topics WHERE subject_id=?", sid)?.m ?? 0) + 1; ensureTopic(sid, num, s(f, "title") || undefined); return "Tema añadido"; });
}
// ---------- Prácticas (lista aparte del temario; solo ✗ sin hacer / ✓ hecha) ----------
export async function addPractice(f: FormData) {
  const sid = n(f, "subject_id")!;
  await wrap(s(f, "back") || `/subjects/${sid}?tab=practicas`, () => {
    const num = n(f, "number") ?? (get<any>("SELECT MAX(number) m FROM practices WHERE subject_id=?", sid)?.m ?? 0) + 1;
    if (get<any>("SELECT id FROM practices WHERE subject_id=? AND number=?", sid, num)) throw new Error(`Ya existe la Práctica ${num}`);
    run("INSERT INTO practices(subject_id,number,title,created_at,updated_at) VALUES(?,?,?,?,?)", sid, num, s(f, "title") || `Práctica ${num}`, now(), now());
    return "Práctica añadida";
  });
}
export async function setPracticeStatus(f: FormData) {
  await wrap(s(f, "back") || "/subjects", () => { run("UPDATE practices SET status=?,updated_at=? WHERE id=?", s(f, "status"), now(), n(f, "id")!); });
}
export async function renamePractice(f: FormData) {
  await wrap(s(f, "back") || "/subjects", () => { if (!s(f, "title")) throw new Error("El nombre no puede estar vacío"); run("UPDATE practices SET title=?,updated_at=? WHERE id=?", s(f, "title"), now(), n(f, "id")!); return "Renombrada"; });
}
export async function deletePractice(f: FormData) {
  await wrap(s(f, "back") || "/subjects", () => { run("DELETE FROM practices WHERE id=?", n(f, "id")!); return "Práctica quitada"; });
}
export async function addExam(f: FormData) {
  await wrap("/exams", () => {
    const sid = n(f, "subject_id"); if (!sid || !s(f, "date")) throw new Error("Asignatura y fecha son obligatorias");
    const id = createExam(sid, s(f, "kind") || "Examen"); const src = { type: "manual", id: null, title: "Introducido por ti" };
    addClaim(id, sid, "date", s(f, "date"), src, undefined, "confirmed");
    if (s(f, "time")) addClaim(id, sid, "time", s(f, "time"), src, undefined, "confirmed");
    if (s(f, "place")) addClaim(id, sid, "place", s(f, "place"), src, undefined, "confirmed");
    for (const t of s(f, "topics").split(/[,\s]+/).filter(Boolean)) if (+t) addClaim(id, sid, "topic_in", String(+t), src, undefined, "confirmed");
    recomputeExam(id); return "Examen creado";
  });
}
export async function editExam(f: FormData) {
  const id = n(f, "id")!, ex = get<any>("SELECT * FROM exams WHERE id=?", id)!;
  await wrap("/exams", () => {
    const src = { type: "manual", id: null, title: "Editado por ti" };
    for (const k of ["date", "time", "place"]) if (s(f, k) && s(f, k) !== (ex as any)[k]) addClaim(id, ex.subject_id, k, s(f, k), src, undefined, "confirmed");
    recomputeExam(id); return "Examen actualizado";
  });
}
/** Resolver contradicción de fecha: se conserva la fecha elegida y se descartan las demás afirmaciones de fecha. */
export async function resolveDate(f: FormData) {
  const id = n(f, "id")!;
  await wrap("/exams", () => {
    run("DELETE FROM claims WHERE exam_id=? AND kind='date' AND value!=?", id, s(f, "value"));
    run("UPDATE claims SET src_type='manual' WHERE exam_id=? AND kind='date'", id); recomputeExam(id); return "Fecha confirmada";
  });
}
export async function resolveTopic(f: FormData) {
  const id = n(f, "id")!, num = s(f, "number");
  await wrap("/exams", () => { run("DELETE FROM claims WHERE exam_id=? AND value=? AND kind=?", id, num, s(f, "keep") === "in" ? "topic_out" : "topic_in"); recomputeExam(id); return "Tema resuelto"; });
}
export async function deleteExam(f: FormData) { await wrap("/exams", () => { run("UPDATE exams SET deleted=1,updated_at=? WHERE id=?", now(), n(f, "id")!); }); }

// ---------- Anuncios y documentos ----------
export async function toggleRead(f: FormData) { await wrap(s(f, "back") || "/announcements", () => { run("UPDATE announcements SET read=? WHERE id=?", n(f, "read")!, n(f, "id")!); }); }
export async function markAllRead() { await wrap("/announcements", () => { run("UPDATE announcements SET read=1"); }); }
export async function markNotifsRead() { await wrap("/", () => { run("UPDATE notifications SET read=1"); run("UPDATE changes SET seen=1"); }); }
export async function setCategory(f: FormData) { await wrap("/announcements", () => { run("UPDATE announcements SET category=? WHERE id=?", s(f, "category"), n(f, "id")!); }); }

async function fileText(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(buf); const { text } = await extractText(pdf, { mergePages: true }); return text;
  }
  return new TextDecoder().decode(buf);
}

export async function importContent(f: FormData) {
  await wrap(s(f, "back") || "/integrations", async () => {
    const kind = s(f, "kind") as "announcement" | "document", sid = n(f, "subject_id");
    const file = f.get("file") as File | null; let text = s(f, "text"), title = s(f, "title");
    if (file && file.size) { text = (text + "\n" + (await fileText(file))).trim(); title ||= file.name; }
    if (!text) throw new Error("Pega un texto o sube un archivo");
    const r = await ingestText({ kind, subjectId: sid, title: title || text.slice(0, 60), text, publishedAt: s(f, "date") || undefined });
    const st = r.stats; const via = r.by === "ai" ? "con IA" : "con reglas locales (sin IA)";
    return r.created || r.changed ? `Analizado ${via}: ${st?.exams ?? 0} examen(es), ${st?.tasks ?? 0} tarea(s), ${st?.topics ?? 0} tema(s)` : "Ese contenido ya estaba importado";
  });
}

export async function importIcsAction(f: FormData) {
  await wrap(s(f, "back") || "/integrations", async () => {
    const mode = (s(f, "mode") || "schedule") as "schedule" | "calendar";
    const file = f.get("file") as File | null; let text = "";
    if (file && file.size) text = await file.text();
    else if (s(f, "url")) {
      text = await icsFromUrl(s(f, "url"));
      // Solo se guarda si de verdad es un calendario (evita guardar por error un enlace de otra página)
      if (!/^\s*BEGIN:VCALENDAR/.test(text)) throw new Error("Esa URL no devuelve un calendario .ics (¿se copió otro enlace?). No se ha guardado.");
      setIcsUrl(s(f, "url")); setSetting("ics_mode", mode);
    }
    else throw new Error("Sube un archivo .ics o indica una URL");
    const r = importIcs(text, mode, `ics:${file?.size ? file.name : "url"}`);
    return `Calendario importado: ${r.total} eventos (${r.created} nuevos, ${r.changed} cambiados, ${r.removed} eliminados)`;
  });
}

// ---------- Integraciones ----------
export async function syncNow() { await wrap("/integrations", async () => { const r = await syncAll(); return "Sincronización terminada: " + Object.entries(r).map(([k, v]) => `${k} ${(v as any)?.error ? "⚠ " + (v as any).error : "✓"}`).join(" · "); }); }
export async function connectMoodle(f: FormData) { await wrap("/integrations", () => { saveMoodle(s(f, "url"), s(f, "token")); return "Moodle conectado (token cifrado)"; }); }
export async function dropMoodle() { await wrap("/integrations", () => { disconnectMoodle(); return "Moodle desconectado"; }); }
export async function connectSpotify() {
  await guard();
  const state = crypto.randomBytes(16).toString("hex");
  (await cookies()).set("spotify_oauth_state", state, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 600 });
  redirect(authorizeUrl(state));
}
export async function dropSpotify() { await wrap("/integrations", () => { dropSpotifySetting(); return "Spotify desconectado"; }); }
export async function connectGoogleCalendar() {
  await guard();
  const state = crypto.randomBytes(16).toString("hex");
  (await cookies()).set("google_calendar_oauth_state", state, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 600 });
  redirect(googleCalendarAuthorizeUrl(state));
}
export async function dropGoogleCalendar() { await wrap("/integrations", () => { disconnectGoogleCalendar(); return "Google Calendar desconectado"; }); }
export async function connectNotion(f: FormData) {
  await wrap(s(f, "back") || "/integrations", async () => {
    saveNotionToken(s(f, "token"));
    if (s(f, "database")) await useExistingDatabase(s(f, "database"));
    else if (s(f, "page")) await createDatabase(s(f, "page"));
    else throw new Error("Indica una página (para crear la base de datos) o una base de datos existente");
    await syncNotion(); return "Notion conectado y sincronizado";
  });
}
export async function dropNotion() { await wrap("/integrations", () => { disconnectNotion(); return "Notion desconectado (tus páginas en Notion no se borran)"; }); }
export async function saveKinds(f: FormData) {
  await wrap("/integrations", () => { setSetting("notion_kinds", JSON.stringify(Object.fromEntries(SYNC_KINDS.map((k) => [k.key, f.get(k.key) === "on"])))); return "Preferencias guardadas"; });
}
export async function finishOnboarding() { await guard(); setSetting("onboarded", "1"); redirect("/"); }

// ---------- Ajustes ----------
export async function saveSettings(f: FormData) { await wrap("/settings", () => { setSetting("weekly_hours", String(n(f, "hours") ?? 12)); return "Guardado"; }); }
export async function saveStudyConfig(f: FormData) {
  await wrap("/settings", () => {
    const t = (k: string, d: string) => { const v = s(f, k); return /^\d\d:\d\d$/.test(v) ? v : d; };
    setSetting("study_cfg", JSON.stringify({
      gym: { on: f.get("gym_on") === "on", start: t("gym_start", "08:00"), end: t("gym_end", "10:00"), days: [1, 2, 3, 4, 5, 6, 0].filter((d) => f.get("gym_d" + d) === "on") },
      lunch: { start: t("lunch_start", "14:00"), end: t("lunch_end", "15:00") }, dinner: { start: t("dinner_start", "21:00"), end: t("dinner_end", "22:00") },
      travelStart: t("travel_start", "13:20"), library: f.get("library") === "on", libraryUntil: t("library_until", "20:40"), homeMin: Math.min(120, Math.max(0, n(f, "home_min") ?? 20)), windowStart: t("win_start", "08:00"), weekendStart: t("weekend_start", "10:00"), weekendEnd: t("weekend_end", "21:00"), weekendBreak: { start: t("wb_start", "13:00"), end: t("wb_end", "16:00") }, windowEnd: t("win_end", "22:00"),
      dailyMaxMin: Math.min(720, Math.max(60, (n(f, "daily_h") ?? 5) * 60)), blockMin: Math.min(180, Math.max(45, n(f, "block_min") ?? 90)), breakMin: 15, buffer: 20,
    }));
    return "Plan de estudio guardado";
  });
}
const num = (v: string) => { const x = v.trim().replace(",", "."); return x === "" || isNaN(Number(x)) ? null : Number(x); };
export async function saveGrade(f: FormData) {
  await wrap("/grades", () => {
    const id = n(f, "id"); const w = num(s(f, "weight"));
    // Si llega "scale", la nota viene en puntos del examen (p. ej. 0,9 sobre 2): se guarda sobre 10.
    const sc = num(s(f, "scale")); const raw = num(s(f, "grade"));
    if (raw !== null && sc && (raw < 0 || raw > sc)) throw new Error(`La nota debe estar entre 0 y ${String(sc).replace(".", ",")}`);
    const g = raw !== null && sc ? Math.round((raw / sc) * 10 * 10000) / 10000 : raw;
    if (g !== null && (g < 0 || g > 10)) throw new Error("La nota debe estar entre 0 y 10");
    if (id) { run("UPDATE grades SET grade=?, weight=COALESCE(?,weight), date=COALESCE(NULLIF(?,''),date), comment=COALESCE(NULLIF(?,''),comment), updated_at=? WHERE id=?", g, w, s(f, "date"), s(f, "comment"), now(), id); return g === null ? "Nota borrada" : "Nota guardada"; }
    if (!n(f, "subject_id") || !s(f, "label")) throw new Error("Indica la asignatura y el nombre de la prueba");
    run("INSERT INTO grades(subject_id,label,weight,grade,date,kind,created_at,updated_at) VALUES(?,?,?,?,?,'manual',?,?)", n(f, "subject_id")!, s(f, "label"), w, g, s(f, "date") || null, now(), now());
    return "Prueba añadida";
  });
}
export async function saveFinalGrade(f: FormData) {
  await wrap("/grades", () => { const g = num(s(f, "final")); if (g !== null && (g < 0 || g > 10)) throw new Error("La nota final debe estar entre 0 y 10"); run("UPDATE subjects SET final_grade=?, updated_at=? WHERE id=?", g, now(), n(f, "id")!); return g === null ? "Nota final borrada" : "Nota final guardada"; });
}
export async function deleteGrade(f: FormData) { await wrap("/grades", () => { run("DELETE FROM grades WHERE id=? AND kind IN ('manual','component')", n(f, "id")!); return "Prueba quitada"; }); }
export async function savePushSub(json: string, ua: string) {
  await requireAuth(); const { saveSubscription } = await import("@/lib/push"); const s = JSON.parse(json);
  if (!s?.endpoint || !s?.keys?.p256dh || !s?.keys?.auth) throw new Error("Suscripción no válida"); saveSubscription(s, ua);
}
export async function dropPushSub(endpoint: string) { await requireAuth(); const { removeSubscription } = await import("@/lib/push"); removeSubscription(endpoint); }
export async function testPush(): Promise<number> { await requireAuth(); const { sendPush } = await import("@/lib/push"); return sendPush("🔔 Asistente UNI", "Así te llegarán los avisos de examen al móvil.", "/"); }
export async function resumeNow() { await wrap("/settings", async () => { const { resumeTerm } = await import("@/lib/pause"); const r = resumeTerm(); return `2.º cuatrimestre reactivado (${r.restored} elementos devueltos)`; }); }
export async function saveNotifications(f: FormData) {
  await wrap("/settings", () => {
    setSetting("notify_kinds", JSON.stringify(Object.keys(NOTIFY_KINDS).filter((k) => f.get(k) === "on")));
    setSetting("mac_notifications", f.get("mac") === "on" ? "1" : "0");
    return "Notificaciones guardadas";
  });
}
export async function wipeData(f: FormData) {
  await wrap("/settings", () => { if (s(f, "confirm") !== "BORRAR") throw new Error('Escribe BORRAR para confirmar'); wipeAllData(); return "Todos los datos eliminados"; });
}

void all; void getSetting; void findSubject;

// Cambio de estado sin redirigir (lo usa el botón del temario para no volver arriba de la página)
export async function setStatusInline(kind: "topic" | "practice", id: number, status: string) {
  await guard();
  run(`UPDATE ${kind === "practice" ? "practices" : "topics"} SET status=?,updated_at=? WHERE id=?`, status, now(), id);
  revalidatePath("/", "layout");
}

// Marca ✓/✗ de un bloque del plan de estudio (sin redirigir). Pulsar la marca activa la quita.
export async function setStudyMark(key: string, mark: "done" | "missed" | null, what?: string) {
  await guard();
  if (!/^\d{4}-\d{2}-\d{2}\|\d{2}:\d{2}\|\d+$/.test(key)) throw new Error("bloque no válido");
  let m: Record<string, string> = {};
  try { m = JSON.parse(getSetting("study_marks") ?? "{}"); } catch {}
  const was = m[key];
  if (mark) m[key] = mark; else delete m[key];
  setSetting("study_marks", JSON.stringify(m));
  // ✓ = lo he estudiado → en Temario esos puntos pasan a ✓ Estudiado; quitar el ✓ (o cambiarlo a ✗) lo deshace
  // (se guarda por día|hora|asignatura: al marcar ✓, el texto de los bloques automáticos cambia, así que no sirve de clave)
  const { tickTopics, untickTopics, rekeyTicks } = await import("@/lib/topicTicks");
  if (mark === "done" && what) tickTopics(key, +key.split("|")[2], what);
  else if (was === "done") untickTopics(key);
  if (mark === "done") { reflowAfterDone(key); // ✓: los siguientes bloques de la sesión empiezan desde ahora
    try { const u = JSON.parse(getSetting("study_reflow_undo") ?? "null"); if (u?.ticked === key && u.movedTo && u.movedTo !== key) rekeyTicks(key, u.movedTo); } catch {} }
  else if (!mark) undoReflow(key); // quitar ese ✓ deshace la recolocación
  revalidatePath("/", "layout");
}
