import { execFile } from "node:child_process";
import { all, get, run, now, getSetting, setSetting } from "./db";
import { daysUntil, fmtLong, today } from "./dates";
import { notify, notifyEnabled } from "./ingest";
import { attendsClass } from "./studyplan";

export const REMINDER_DAYS = [3, 2, 1];

function osNotify(title: string, body: string) {
  if (process.platform !== "darwin" || process.env.NO_OS_NOTIFY || getSetting("mac_notifications") === "0") return;
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  execFile("osascript", ["-e", `display notification "${esc(body)}" with title "${esc(title)}" sound name "Glass"`], () => {});
}

/**
 * Avisos de examen a 3, 2 y 1 día. Cada aviso se envía una sola vez por examen y fecha (si el examen cambia de fecha, se reinicia).
 * Si el servidor estuvo apagado y se saltó un aviso, solo se manda el que corresponde hoy (no se acumulan).
 */
export function checkExamReminders(): number {
  let sent = 0;
  if (!notifyEnabled("reminder")) return 0;
  const exams = all<any>("SELECT e.*, s.name sname FROM exams e JOIN subjects s ON s.id=e.subject_id WHERE e.deleted=0 AND e.date IS NOT NULL AND e.date>=?", today());
  for (const e of exams) {
    const d = daysUntil(e.date);
    if (!REMINDER_DAYS.includes(d)) { // día intermedio: nada que avisar
      continue;
    }
    const key = (n: number) => `exam:${e.id}:${e.date}:${n}`;
    if (get("SELECT 1 FROM reminders_sent WHERE key=?", key(d))) continue;
    for (const n of REMINDER_DAYS.filter((x) => x > d)) run("INSERT OR IGNORE INTO reminders_sent(key,at) VALUES(?,?)", key(n), now()); // avisos anteriores ya no tienen sentido
    run("INSERT INTO reminders_sent(key,at) VALUES(?,?)", key(d), now());
    const when = d === 1 ? "MAÑANA" : `en ${d} días`;
    const detail = `${fmtLong(e.date)}${e.time ? " a las " + e.time : ""}${e.place ? " · " + e.place : ""}`;
    const title = `⏰ Examen ${when}: ${e.sname}`;
    notify("reminder", title, `${e.kind ?? "Examen"} — ${detail}`, "/exams");
    osNotify(title, `${e.kind ?? "Examen"} — ${detail}`);
    // un aviso nuevo de un examen deja como leídos los anteriores del mismo examen (no se acumulan los de 3, 2 y 1 día)
    const last = get<{ id: number }>("SELECT MAX(id) id FROM notifications WHERE kind='reminder' AND title=?", title)?.id;
    if (last) run("UPDATE notifications SET read=1 WHERE kind='reminder' AND id<>? AND title LIKE ?", last, `⏰ Examen %: ${e.sname}`);
    sent++;
  }
  sent += nudgeOfficialExams();
  return sent;
}

export const officialExamsImported = () => !!get("SELECT 1 FROM claims WHERE src_type LIKE 'ics:%examen%' OR src_type LIKE 'ics:%evalua%'");

/** Hasta que se importe el calendario oficial de exámenes, una vez por semana recuerda exportarlo de UACloud. */
function nudgeOfficialExams(): number {
  if (!notifyEnabled("reminder") || officialExamsImported()) return 0;
  const last = getSetting("exams_nudge_at");
  if (last && Date.now() - new Date(last).getTime() < 7 * 86400000) return 0;
  if (!last) { setSetting("exams_nudge_at", now()); return 0; } // el primer aviso es dentro de una semana
  setSetting("exams_nudge_at", now());
  const title = "🧠 ¿Ya han publicado horas y aulas de los exámenes?";
  const body = "Las fechas oficiales ya están cargadas. Si la UA publica el iCal de exámenes (UACloud → Horarios), súbelo en Integraciones para añadir hora y aula.";
  notify("reminder", title, body, "/integrations"); osNotify(title, body);
  return 1;
}


export const CLASS_OFFSETS = [60, 30, 10]; // minutos antes de cada clase

/**
 * Avisos de clase a 60, 30 y 10 minutos. Se comprueba cada minuto. Cada aviso se envía una sola vez por clase;
 * si el Mac estuvo dormido solo se manda el que corresponde ahora (no se acumulan). En clases seguidas (menos de 30 min
 * tras la anterior) solo se avisa 10 min antes, con el aula, por si cambias de sala.
 */
export function checkClassReminders(at: Date = new Date()): number {
  if (!notifyEnabled("class")) return 0;
  const ymd = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
  const nowMin = at.getHours() * 60 + at.getMinutes() + at.getSeconds() / 60;
  const classes = all<any>("SELECT e.*, s.name sname FROM events e LEFT JOIN subjects s ON s.id=e.subject_id WHERE e.kind='class' AND e.deleted=0 AND substr(e.start,1,10)=? AND length(e.start)>10 ORDER BY e.start", ymd).filter((c) => attendsClass(c.start)); // solo las clases a las que vas
  const mins = (t: string) => +t.slice(11, 13) * 60 + +t.slice(14, 16);
  let sent = 0;
  classes.forEach((c, i) => {
    const start = mins(c.start), left = start - nowMin;
    if (left <= 0 || left > CLASS_OFFSETS[0]) return;
    const prev = classes[i - 1], backToBack = !!prev && start - mins(prev.end ?? prev.start) < 30;
    const applicable = (backToBack ? [10] : CLASS_OFFSETS).filter((o) => left <= o);
    if (!applicable.length) return;
    const offset = Math.min(...applicable), key = (o: number) => `class:${c.id}:${c.start}:${o}`;
    if (get("SELECT 1 FROM reminders_sent WHERE key=?", key(offset))) return;
    for (const o of CLASS_OFFSETS.filter((x) => x >= offset)) run("INSERT OR IGNORE INTO reminders_sent(key,at) VALUES(?,?)", key(o), now());
    const eta = Math.max(1, Math.round(left)), when = eta >= 55 ? "en 1 hora" : `en ${eta} min`;
    const kind = c.variant === "practice" ? "prácticas" : c.variant === "theory" ? "teoría" : "";
    const title = `🎓 Clase ${when}: ${c.title}`;
    const body = `${c.start.slice(11, 16)}${c.end ? "–" + c.end.slice(11, 16) : ""}${kind ? " · " + kind : ""}${c.place ? " · " + c.place : ""}`;
    notify("class", title, body, "/schedule");
    run("UPDATE notifications SET read=1 WHERE kind='class'"); // quedan en el historial pero no llenan el Inicio
    // las clases avisan SOLO al móvil (push); no se muestra notificación del sistema en el Mac
    sent++;
  });
  return sent;
}


/**
 * Recordatorio diario de tareas: las tareas con «daily_reminder» (hora HH:mm) avisan una vez al día a esa hora (solo al móvil)
 * hasta que se completan o pasa su fecha límite. Si el Mac estuvo dormido, se envía al despertar ese mismo día (hasta las 21:00).
 */
/** Tareas con «posponer cada día»: si siguen pendientes y su fecha ya pasó, se mueven a hoy. */
export function rollTasks(at: Date = new Date()): number {
  const ymd = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
  const late = all<any>("SELECT id,due FROM tasks WHERE deleted=0 AND status!='done' AND auto_postpone=1 AND due IS NOT NULL AND substr(due,1,10)<?", ymd);
  for (const t of late) run("UPDATE tasks SET due=?,updated_at=? WHERE id=?", ymd + t.due.slice(10), now(), t.id);
  return late.length;
}

export function checkTaskReminders(at: Date = new Date()): number {
  rollTasks(at);
  if (!notifyEnabled("task_daily")) return 0;
  const ymd = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
  const nowMin = at.getHours() * 60 + at.getMinutes();
  let sent = 0;
  for (const t of all<any>("SELECT t.*, s.name sname FROM tasks t LEFT JOIN subjects s ON s.id=t.subject_id WHERE t.deleted=0 AND t.status!='done' AND t.daily_reminder IS NOT NULL AND (t.due IS NULL OR substr(t.due,1,10)>=?)", ymd)) {
    const at0 = +t.daily_reminder.slice(0, 2) * 60 + +t.daily_reminder.slice(3, 5);
    if (nowMin < at0 || nowMin > 21 * 60) continue;
    const key = `daily:${t.id}:${ymd}`;
    if (get("SELECT 1 FROM reminders_sent WHERE key=?", key)) continue;
    run("INSERT INTO reminders_sent(key,at) VALUES(?,?)", key, now());
    const left = t.due ? daysUntil(t.due.slice(0, 10), ymd) : null;
    const body = `${t.sname ? t.sname + " · " : ""}${left === null ? "sin fecha límite" : left === 0 ? "vence HOY" : left === 1 ? "vence mañana" : `vence el ${fmtLong(t.due.slice(0, 10))} (quedan ${left} días)`}`;
    notify("task_daily", `📝 Hoy: ${t.title}`, body, "/tasks");
    run("UPDATE notifications SET read=1 WHERE kind='task_daily'"); // historial; el aviso va al móvil
    sent++;
  }
  return sent;
}
