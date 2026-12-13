import { all } from "./db";
import { norm } from "./ingest";

const STOP = new Set(["de", "del", "la", "el", "los", "las", "y", "en", "a", "mi", "mis", "un", "una", "con", "para", "que", "por"]);
const TYPES: Record<string, string> = { examen: "exam", examenes: "exam", tarea: "task", tareas: "task", trabajo: "task", trabajos: "task", entrega: "task", entregas: "task",
  anuncio: "ann", anuncios: "ann", aviso: "ann", avisos: "ann", tema: "topic", temas: "topic", temario: "topic", evento: "event", eventos: "event", clase: "event", clases: "event",
  documento: "doc", documentos: "doc", material: "doc", materiales: "doc", asignatura: "subject", asignaturas: "subject" };

export type Hit = { type: string; title: string; sub?: string; href: string; snippet?: string; color?: string };

export function search(query: string): Hit[] {
  const toks = norm(query).split(" ").filter((t) => t && !STOP.has(t));
  if (!toks.length) return [];
  const types = new Set(toks.map((t) => TYPES[t]).filter(Boolean));
  const pendingOnly = toks.some((t) => t.startsWith("pendiente"));
  const rest = toks.filter((t) => !TYPES[t] && !t.startsWith("pendiente"));
  const hits: Hit[] = [];
  const ok = (hay: string) => rest.every((t) => norm(hay).includes(t));
  const want = (t: string) => !types.size || types.has(t);
  const sn = (r: any) => r.sname ?? "";
  if (want("subject")) for (const s of all<any>("SELECT * FROM subjects WHERE hidden=0")) if (ok(`${s.name} ${s.code ?? ""} ${s.teacher ?? ""}`)) hits.push({ type: "Asignatura", title: s.name, sub: s.teacher, href: `/subjects/${s.id}`, color: s.color });
  if (want("task")) for (const t of all<any>("SELECT t.*, s.name sname, s.color FROM tasks t LEFT JOIN subjects s ON s.id=t.subject_id WHERE t.deleted=0")) if ((!pendingOnly || t.status !== "done") && ok(`${t.title} ${t.description ?? ""} ${sn(t)}`)) hits.push({ type: "Tarea", title: t.title, sub: `${sn(t)} · ${t.due ?? "sin fecha"}`, href: "/tasks", color: t.color });
  if (want("exam")) for (const e of all<any>("SELECT e.*, s.name sname, s.color FROM exams e JOIN subjects s ON s.id=e.subject_id WHERE e.deleted=0 AND (e.date IS NULL OR e.date>=date('now','localtime'))")) if (ok(`${e.title} ${sn(e)} ${e.place ?? ""} examen`)) hits.push({ type: "Examen", title: e.title, sub: `${e.date ?? "sin fecha"} ${e.time ?? ""}`, href: "/exams", color: e.color });
  if (want("ann")) for (const a of all<any>("SELECT a.*, s.name sname, s.color FROM announcements a LEFT JOIN subjects s ON s.id=a.subject_id")) if (ok(`${a.title} ${a.body ?? ""} ${sn(a)}`)) hits.push({ type: "Anuncio", title: a.title, sub: sn(a), snippet: (a.summary ?? a.body ?? "").slice(0, 140), href: "/announcements", color: a.color });
  if (want("doc")) for (const d of all<any>("SELECT d.*, s.name sname, s.color FROM documents d LEFT JOIN subjects s ON s.id=d.subject_id")) if (ok(`${d.title} ${d.text ?? ""} ${sn(d)}`)) hits.push({ type: "Documento", title: d.title, sub: sn(d), href: d.subject_id ? `/subjects/${d.subject_id}` : "/subjects", color: d.color });
  if (want("topic")) for (const t of all<any>("SELECT t.*, s.name sname, s.color FROM topics t JOIN subjects s ON s.id=t.subject_id")) if (ok(`${t.title} tema ${t.number} ${sn(t)}`)) hits.push({ type: "Tema", title: `Tema ${t.number}: ${t.title}`, sub: sn(t), href: "/syllabus", color: t.color });
  if (want("event")) for (const e of all<any>("SELECT e.*, s.name sname, s.color FROM events e LEFT JOIN subjects s ON s.id=e.subject_id WHERE e.deleted=0")) if (ok(`${e.title} ${sn(e)} ${e.place ?? ""}`)) hits.push({ type: e.kind === "class" ? "Clase" : "Evento", title: e.title, sub: e.start.replace("T", " "), href: e.kind === "class" ? "/schedule" : "/calendar", color: e.color });
  return hits.slice(0, 80);
}
