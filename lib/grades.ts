import { all, get, run, now } from "./db";

export type GradeRow = { id: number; subject_id: number; exam_id: number | null; label: string; weight: number | null; grade: number | null; max: number; date: string | null; comment: string | null; kind: string };

type Rule = { labels: string[]; min: number; cap: number | "grade"; text: string };
type Scheme = { rows: { label: string; weight?: number; link?: string; comment: string }[]; rules?: Rule[]; formula?: "mates"; guide: string };

const C2 = "Convocatoria ordinaria (C2)", C3 = "Convocatoria ordinaria (C3)";
export const GUIDE = (code: string) => `https://cvnet.cpd.ua.es/Guia-Docente/?wlengua=es&wcodasi=${code}&scaca=2026-27`;

/** Sistemas de evaluación 2026-27 tomados de las guías docentes oficiales de la UA. Notas siempre de 0 a 10 en cada prueba. */
export const SCHEMES: Record<string, Scheme> = {
  "22000": { guide: GUIDE("22000"), formula: "mates", rows: [
    { label: "Primer examen (N1)", weight: 50, link: "Primer examen", comment: "No recuperable. Lunes 9 nov, 13:00. Vale 5 pts con 0,5·N1+0,5·N2 o 2 pts con 0,2·N1+0,8·N2 (se queda la mejor)." },
    { label: "Examen final (N2)", weight: 50, link: C2, comment: "Toda la materia. Vale 5 pts (50/50) u 8 pts (20/80), la que más te convenga." }] },
  "22001": { guide: GUIDE("22001"), rows: [
    { label: "Control 1", weight: 7.5, link: "Control 1", comment: "Vale 0,75 pts (RESULTADOS CONTROL 1.pdf, 19-oct); parte del 30 % de controles y experimentos. Por debajo de 0,38 no se aprueban los temas 1 y 2, pero cuenta para la continua. No recuperable." },
    { label: "Controles y experimentos", weight: 22.5, comment: "Resto del 30 % (controles cortos + experimentos) sin contar el Control 1. No recuperable. Asistencia a experimentos obligatoria." },
    { label: "Primer parcial", weight: 35, link: "Parcial 1", comment: "Liberatorio; primera mitad del temario." },
    { label: "Segundo parcial (enero)", weight: 35, link: C2, comment: "Fecha oficial C2." }] },
  "22002": { guide: GUIDE("22002"), rows: [
    { label: "Entrega de práctica (práctica 8)", weight: 25, comment: "En grupo (2-4); 1,5 entrega + 1 presentación (sobre 2,5)." },
    { label: "Participación en clases prácticas", weight: 10, comment: "Prácticas 1 a 6." },
    { label: "Resolución de práctica (práctica 7)", weight: 15, comment: "Individual, en clase." },
    { label: "Examen final (test)", weight: 50, link: C2, comment: "Test: aciertos − fallos/3." }],
    rules: [{ labels: ["Examen final"], min: 4, cap: 4.5, text: "Mínimo 2 sobre 5 (un 4 sobre 10) en el examen; si no, la nota máxima es un 4,5." }] },
  "22003": { guide: GUIDE("22003"), rows: [
    { label: "Participación en clases prácticas", weight: 10, comment: "" },
    { label: "Test teoría temas 1-4", weight: 25, comment: "" },
    { label: "Test teoría temas 5-9", weight: 25, comment: "" },
    { label: "Prueba práctica temas 1-4", weight: 20, comment: "Lecturas y problemas." },
    { label: "Prueba práctica temas 5-9", weight: 20, comment: "Problemas y lecturas." },
    { label: C2, link: C2, comment: "Solo si no superas la evaluación continua: examen sobre 10 (no suma a la media de la continua)." }],
    rules: [{ labels: [], min: 5, cap: 4.9, text: "Se supera la evaluación continua con 5 puntos en total; si no, vas a la convocatoria de enero (C2)." }] },
  "22004": { guide: GUIDE("22004"), rows: [
    { label: "Pruebas prácticas (supuesto práctico)", weight: 25, comment: "Semana 15." },
    { label: "Control (lecciones 1-5 de la parte general)", weight: 25, comment: "Semanas 7-8, en horario de clase. No liberatorio." },
    { label: "Examen final (test)", weight: 50, link: C2, comment: "Toda la materia. Manual: Gallego/Fernández, Tirant lo Blanch." }],
    rules: [{ labels: ["Examen final"], min: 4, cap: "grade", text: "Si el final es menor de 4, la nota es la del examen final (no se hace media)." }] },
  "22005": { guide: GUIDE("22005"), rows: [
    { label: "Evaluación continua", weight: 50, comment: "Cuenta si el final es ≥ 4." },
    { label: "Examen final", weight: 50, link: C3, comment: "Teórico-práctico de desarrollo." }],
    rules: [{ labels: ["Examen final"], min: 4, cap: "grade", text: "Si el final es menor de 4, la nota es la del examen final." }] },
  "22006": { guide: GUIDE("22006"), rows: [
    { label: "Primer control (temas 1-5)", weight: 50, comment: "Hacia la semana 7." },
    { label: "Segundo control (temas 6-11)", weight: 50, link: C3, comment: "El día del examen final." }] },
  "22007": { guide: GUIDE("22007"), rows: [
    { label: "Participación y actividades", weight: 10, comment: "Clase y Moodle." },
    { label: "Examen parcial (hasta tema 5)", weight: 30, comment: "Mínimo 4 sobre 10." },
    { label: "Examen final", weight: 60, link: C3, comment: "Mínimo 40 % del valor de la prueba final." }],
    rules: [{ labels: ["Examen final"], min: 4, cap: 4.9, text: "Con menos de un 4 en el final no se supera la asignatura." }, { labels: ["Examen parcial"], min: 4, cap: 4.9, text: "Hace falta un 4 sobre 10 en el parcial para hacer media." }] },
  "22008": { guide: GUIDE("22008"), rows: [
    { label: "Prueba escrita 1 (unidades 1-3)", weight: 30, comment: "A mitad de cuatrimestre." },
    { label: "Prueba escrita 2", weight: 30, comment: "Final de cuatrimestre." },
    { label: "Examen final", weight: 40, link: C3, comment: "Sin nota mínima." }],
    rules: [{ labels: ["Prueba escrita 1", "Prueba escrita 2"], min: 4, cap: 4.9, text: "La evaluación continua (media de las dos pruebas) debe llegar al 40 % (un 4)." }] },
  "22009": { guide: GUIDE("22009"), rows: [
    { label: "Asistencia y participación", weight: 10, comment: "Lo comunica el profesor." },
    { label: "Examen primera parte (temas 1-3)", weight: 45, comment: "Hacia la semana 9." },
    { label: "Examen segunda parte (temas 4-6)", weight: 45, link: C3, comment: "Fecha oficial C3." }],
    rules: [{ labels: ["Examen segunda parte"], min: 4, cap: 4.5, text: "Con menos de un 4 en la segunda parte, la nota máxima es un 4,5." }] },
};

export const round1 = (n: number) => Math.round(n * 10) / 10;
export const fmt = (n: number | null | undefined) => (n === null || n === undefined ? "—" : String(round1(n)).replace(".", ","));
export const rulesOf = (code: string | null) => (code ? SCHEMES[code]?.rules?.map((r) => r.text) ?? [] : []);

/** Crea las filas que faltan (una por examen + las pruebas de evaluación) y enlaza cada prueba con su examen. Idempotente. */
export function ensureGradeRows() {
  for (const e of all<any>("SELECT * FROM exams WHERE deleted=0 AND subject_id IN (SELECT id FROM subjects WHERE hidden=0)")) {
    if (get("SELECT 1 FROM grades WHERE exam_id=?", e.id)) continue;
    run("INSERT INTO grades(subject_id,exam_id,label,date,kind,created_at,updated_at) VALUES(?,?,?,?,?,?,?)", e.subject_id, e.id, e.kind ?? "Examen", e.date, "exam", now(), now());
  }
  for (const [code, sc] of Object.entries(SCHEMES)) {
    const s = get<any>("SELECT id FROM subjects WHERE code=? AND hidden=0", code); if (!s) continue;
    for (const r of sc.rows) {
      const exam = r.link ? get<any>("SELECT id,date FROM exams WHERE subject_id=? AND kind=? AND deleted=0", s.id, r.link) : null;
      const ex = get<any>("SELECT id,exam_id FROM grades WHERE subject_id=? AND label=?", s.id, r.label);
      if (ex) {
        if (exam && ex.exam_id !== exam.id) { run("DELETE FROM grades WHERE exam_id=? AND id!=?", exam.id, ex.id); run("UPDATE grades SET exam_id=?, date=?, kind='exam' WHERE id=?", exam.id, exam.date, ex.id); }
        run("UPDATE grades SET weight=?, comment=? WHERE id=? AND kind!='manual'", r.weight ?? null, r.comment, ex.id);
        continue;
      }
      if (exam) run("DELETE FROM grades WHERE exam_id=?", exam.id);
      run("INSERT INTO grades(subject_id,exam_id,label,weight,date,comment,kind,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)", s.id, exam?.id ?? null, r.label, r.weight ?? null, exam?.date ?? null, r.comment, exam ? "exam" : "component", now(), now());
    }
  }
}

export type Summary = { current: number | null; note: string; need: string | null; applied: string[]; graded: number; total: number; passed: boolean | null };

const avgOf = (rows: GradeRow[], labels: string[]) => {
  const g = rows.filter((r) => labels.some((l) => r.label.startsWith(l)) && r.grade !== null).map((r) => (r.grade as number) / r.max * 10);
  return g.length ? g.reduce((a, b) => a + b, 0) / g.length : null;
};

/** Nota provisional de una asignatura: media ponderada de lo evaluado + reglas de la guía (mínimos, topes). */
export function summarize(code: string | null, rows: GradeRow[]): Summary {
  const graded = rows.filter((r) => r.grade !== null).length;
  const sc = code ? SCHEMES[code] : undefined;
  if (sc?.formula === "mates") {
    const n1 = rows.find((r) => r.label.startsWith("Primer examen"))?.grade ?? null, n2 = rows.find((r) => r.label.startsWith("Examen final"))?.grade ?? null;
    if (n1 === null && n2 === null) return { current: null, note: "Sin notas todavía", need: null, applied: [], graded, total: rows.length, passed: null };
    const a = n1 ?? 0, b = n2 ?? 0, final = Math.max(0.5 * a + 0.5 * b, 0.2 * a + 0.8 * b);
    let need: string | null = null;
    if (n1 !== null && n2 === null) { const x = Math.max((5 - 0.5 * n1) / 0.5, (5 - 0.2 * n1) / 0.8); need = x <= 0 ? "Ya tienes el aprobado asegurado" : x <= 10 ? `Necesitas un ${fmt(Math.ceil(x * 10) / 10)} en el examen final para aprobar` : "Con esa nota ya no llegas al 5 en la convocatoria ordinaria"; }
    return { current: final, note: n2 === null ? "Provisional: el examen final cuenta 0 hasta que lo hagas · nota final = máx(0,5·N1+0,5·N2 ; 0,2·N1+0,8·N2)" : "Nota final = máx(0,5·N1+0,5·N2 ; 0,2·N1+0,8·N2)", need, applied: [], graded, total: rows.length, passed: n2 === null ? null : final >= 5 };
  }
  const w = rows.filter((r) => r.weight !== null), done = w.filter((r) => r.grade !== null);
  if (!done.length) return { current: null, note: w.length ? "Sin notas todavía" : "Añade las pruebas de evaluación con su peso para ver la media", need: null, applied: [], graded, total: rows.length, passed: null };
  const wd = done.reduce((a, r) => a + (r.weight ?? 0), 0), sum = done.reduce((a, r) => a + ((r.grade ?? 0) / r.max) * 10 * (r.weight ?? 0), 0);
  const totalW = w.reduce((a, r) => a + (r.weight ?? 0), 0), remaining = totalW - wd;
  let current = sum / wd; const applied: string[] = [];
  for (const rule of sc?.rules ?? []) {
    if (!rule.labels.length) { if (remaining <= 0 && sum / totalW < rule.min) { current = Math.min(current, rule.cap as number); applied.push(rule.text); } continue; } // regla sobre el total
    const v = avgOf(rows, rule.labels);
    if (v !== null && v < rule.min) { current = Math.min(current, rule.cap === "grade" ? v : (rule.cap as number)); applied.push(rule.text); }
  }
  let need: string | null = null;
  if (remaining > 0 && Math.abs(totalW - 100) < 0.5) { const x = (500 - sum) / remaining; need = x <= 0 ? "Ya tienes el aprobado asegurado" : x <= 10 ? `Necesitas un ${fmt(Math.ceil(x * 10) / 10)} de media en el ${fmt(remaining)} % que falta para aprobar` : "Con las notas actuales ya no llegas al 5"; }
  return { current, note: `Media ponderada de lo evaluado (${fmt(wd)} % de la nota)`, need, applied, graded, total: rows.length, passed: remaining <= 0 ? current >= 5 : null };
}
