import { all } from "./db";

export const KIND_COLOR = { class: "#64748b", exam: "#111827", delivery: "#78350f", task: "#be185d", event: "#475569", notice: "#a16207", study: "#8b5cf6" } as const;
export const KIND_LABEL = { class: "Clases", exam: "Exámenes", delivery: "Entregas", task: "Tareas", event: "Eventos", notice: "Avisos importantes", study: "Estudio" } as const;
// Clases: teoría = gris claro, prácticas = gris oscuro (los colores vivos quedan para las asignaturas del plan de estudio)
export const VARIANT_COLOR = { theory: "#cbd5e1", practice: "#334155" } as const;
export const VARIANT_LABEL = { theory: "Clases de teoría", practice: "Clases de prácticas" } as const;
export const classColor = (variant?: string | null) => (variant === "practice" ? VARIANT_COLOR.practice : VARIANT_COLOR.theory);
const ADMIN = /delegad|matr[ií]cula|recibo|pago|tasa|beca|secretar[ií]a|convalid|erasmus|carnet|certificad|seguro|expediente|solicitud/i;
export const taskArea = (t: { area?: string | null; subject_id?: number | null; title: string }) => t.area ?? (!t.subject_id || ADMIN.test(t.title) ? "uni" : "asignatura");
export type Entry = { date: string; time: string | null; end?: string | null; title: string; kind: keyof typeof KIND_COLOR; href: string; sub?: string; variant?: string | null; color?: string };

export function entriesBetween(from: string, to: string): Entry[] {
  const out: Entry[] = [];
  for (const e of all<any>("SELECT e.*, s.name sname FROM events e LEFT JOIN subjects s ON s.id=e.subject_id WHERE e.deleted=0 AND substr(e.start,1,10) BETWEEN ? AND ?", from, to))
    out.push({ date: e.start.slice(0, 10), time: e.start.length > 10 ? e.start.slice(11, 16) : null, end: e.end && e.end.length > 10 ? e.end.slice(11, 16) : null, title: e.title, kind: e.kind === "class" ? "class" : "event", href: e.kind === "class" ? "/schedule" : "/calendar", sub: e.place ?? e.sname, variant: e.variant });
  for (const e of all<any>("SELECT e.*, s.name sname FROM exams e JOIN subjects s ON s.id=e.subject_id WHERE e.deleted=0 AND e.date>=date('now','localtime') AND e.date BETWEEN ? AND ?", from, to))
    out.push({ date: e.date, time: e.time, title: `Examen ${e.sname}`, kind: "exam", href: "/exams", sub: e.place });
  for (const t of all<any>("SELECT t.*, s.name sname FROM tasks t LEFT JOIN subjects s ON s.id=t.subject_id WHERE t.deleted=0 AND t.due IS NOT NULL AND substr(t.due,1,10) BETWEEN ? AND ?", from, to)) {
    if (taskArea(t) !== "asignatura") continue; // pagos y gestiones no van al calendario
    out.push({ date: t.due.slice(0, 10), time: t.due.length > 10 ? t.due.slice(11, 16) : null, title: t.title, kind: t.kind === "entrega" || t.kind === "trabajo" ? "delivery" : "task", href: "/tasks", sub: t.sname }); }
  for (const a of all<any>("SELECT * FROM announcements WHERE category='important' AND substr(published_at,1,10) BETWEEN ? AND ?", from, to))
    out.push({ date: a.published_at.slice(0, 10), time: null, title: a.title, kind: "notice", href: "/announcements" });
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""));
}
