import { all, get, run, db, now, getSetting, setSetting } from "./db";
import { today } from "./dates";
import { notify } from "./ingest";
import { execFile } from "node:child_process";

/** Tablas con datos por asignatura que se aparcan (se guardan aparte y se quitan de las pantallas) */
const TABLES: { t: string; where: (ids: string) => string }[] = [
  { t: "exams", where: (ids) => `subject_id IN (${ids})` }, { t: "tasks", where: (ids) => `subject_id IN (${ids})` },
  { t: "announcements", where: (ids) => `subject_id IN (${ids})` }, { t: "documents", where: (ids) => `subject_id IN (${ids})` },
  { t: "topics", where: (ids) => `subject_id IN (${ids})` }, { t: "grades", where: (ids) => `subject_id IN (${ids})` },
  { t: "claims", where: (ids) => `subject_id IN (${ids})` }, { t: "changes", where: (ids) => `subject_id IN (${ids})` },
  { t: "events", where: (ids) => `subject_id IN (${ids}) AND kind!='class'` }, // las clases (el horario) se quedan
];
export type Pause = { term: number; until: string };
export const getPause = (): Pause | null => { try { return JSON.parse(getSetting("term_pause") ?? "null"); } catch { return null; } };
export const isHiddenSubject = (id: number | null | undefined) => !!id && get<any>("SELECT hidden FROM subjects WHERE id=?", id)?.hidden === 1;

/** Aparca todo lo de un cuatrimestre salvo el horario. Reversible: resumeTerm() lo devuelve tal cual (mismos ids). */
export function pauseTerm(term: number, until: string) {
  const ids = all<{ id: number }>("SELECT id FROM subjects WHERE term=?", term).map((s) => s.id);
  if (!ids.length) return { moved: 0 };
  const list = ids.join(","), d = db(); let moved = 0;
  d.exec("BEGIN");
  try {
    for (const { t, where } of TABLES) {
      for (const r of all<any>(`SELECT * FROM ${t} WHERE ${where(list)}`)) { run("INSERT INTO parked(tbl,row) VALUES(?,?)", t, JSON.stringify(r)); moved++; }
      run(`DELETE FROM ${t} WHERE ${where(list)}`);
    }
    run(`UPDATE subjects SET hidden=1 WHERE id IN (${list})`);
    setSetting("term_pause", JSON.stringify({ term, until })); setSetting("term_pause_ack", null as any);
    d.exec("COMMIT");
  } catch (e) { d.exec("ROLLBACK"); throw e; }
  return { moved, subjects: ids.length };
}

export function resumeTerm() {
  const p = getPause(); const d = db(); let restored = 0;
  d.exec("BEGIN");
  try {
    for (const r of all<{ tbl: string; row: string }>("SELECT tbl,row FROM parked ORDER BY id")) {
      const o = JSON.parse(r.row), cols = Object.keys(o);
      run(`INSERT OR REPLACE INTO ${r.tbl}(${cols.join(",")}) VALUES(${cols.map(() => "?").join(",")})`, ...cols.map((c) => o[c]));
      restored++;
    }
    run("DELETE FROM parked"); run("UPDATE subjects SET hidden=0 WHERE hidden=1"); setSetting("term_pause", null);
    d.exec("COMMIT");
  } catch (e) { d.exec("ROLLBACK"); throw e; }
  return { restored, term: p?.term };
}

const osNotify = (title: string, body: string) => {
  if (process.platform !== "darwin" || process.env.NO_OS_NOTIFY) return;
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  execFile("osascript", ["-e", `display notification "${esc(body)}" with title "${esc(title)}" sound name "Glass"`], () => {});
};

/**
 * Llegada la fecha (15 dic): devuelve el cuatrimestre aparcado y AVISA al usuario para que pida a Claude actualizarlo desde UACloud
 * (esa lectura necesita su sesión, así que no puede hacerse sola). El aviso se repite cada día hasta que se actualice.
 */
export function checkResume(): boolean {
  const p = getPause();
  if (p && today() >= p.until) {
    const r = resumeTerm();
    const title = `📚 ${p.term}.º cuatrimestre reactivado: pide a Claude que lo actualice`;
    notify("system", title, `Hoy es ${p.until}: he devuelto lo guardado (${r.restored} elementos). Dile a Claude «actualiza el ${p.term}.º cuatrimestre» (o /cambios) para leer UACloud y poner al día anuncios, materiales y fechas.`, "/");
    osNotify(title, "Dile a Claude: «actualiza el 2.º cuatrimestre» (o /cambios) con tu sesión de UACloud abierta.");
    setSetting("term_pause_ack", "pending"); setSetting("term_nudge_day", today());
    return true;
  }
  if (!p && getSetting("term_pause_ack") === "pending" && getSetting("term_nudge_day") !== today()) { // recordatorio diario hasta que se actualice
    notify("system", "📚 Pendiente: actualizar el 2.º cuatrimestre con Claude", "Aún no se ha puesto al día desde UACloud. Dile a Claude «actualiza el 2.º cuatrimestre» (o /cambios).", "/");
    osNotify("📚 Pendiente: actualizar el 2.º cuatrimestre", "Dile a Claude: «actualiza el 2.º cuatrimestre».");
    setSetting("term_nudge_day", today());
  }
  return false;
}
void now;
