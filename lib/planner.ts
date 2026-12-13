import { all, get, getSetting } from "./db";
import { today, addDays, daysUntil, mondayOf } from "./dates";
import { examTopicNumbers } from "./ingest";

export const TOPIC_STATUS: Record<string, { label: string; w: number; dot: string }> = {
  not_started: { label: "Sin estudiar", w: 0, dot: "❌" },
  summarized: { label: "Resumen hecho", w: 0.3, dot: "📝" },
  in_progress: { label: "En progreso", w: 0.5, dot: "🟡" },
  studied: { label: "Estudiado", w: 0.85, dot: "✅" },
  reviewed: { label: "Repasado", w: 1, dot: "⭐" },
};

/** Temario por puntos de la guía: «1.3 Título» → tema 1, punto «1.3». */
export const subTopic = (title: string) => { const m = title.match(/^(\d+)\.(\d+|P)\s+(.*)$/); return m ? { tema: +m[1], code: m[2] === "P" ? "Práct." : `${m[1]}.${m[2]}`, rest: m[3] } : null; };

export function examTopics(examId: number, subjectId: number) {
  const { numbers, conflicts } = examTopicNumbers(examId);
  if (!numbers.length) return { topics: [] as any[], conflicts, prep: null as number | null };
  const ph = numbers.map(() => "?").join(",");
  const topics = all<any>(`SELECT * FROM topics WHERE subject_id=? AND number IN (${ph}) ORDER BY number`, subjectId, ...numbers);
  const prep = Math.round((topics.reduce((a, t) => a + (TOPIC_STATUS[t.status]?.w ?? 0), 0) / topics.length) * 100);
  return { topics, conflicts, prep };
}

export type Agenda = { bucket: "HOY" | "MAÑANA" | "ESTA SEMANA"; level: "red" | "orange" | "yellow"; title: string; subject?: string; color?: string; minutes: number; why: string; href: string; score: number };

/** Prioriza tareas y estudio con reglas transparentes (fecha límite, prioridad, dificultad≈tiempo estimado, cercanía de exámenes). */
export function buildAgenda(): Agenda[] {
  const t0 = today(), items: Agenda[] = [];
  const subj = new Map(all<any>("SELECT id,name,color FROM subjects").map((s) => [s.id, s]));
  for (const t of all<any>("SELECT * FROM tasks WHERE deleted=0 AND status!='done' AND due IS NOT NULL")) {
    const d = daysUntil(t.due, t0), min = t.est_minutes ?? 60, s = subj.get(t.subject_id);
    if (d > 7) continue;
    const big = min >= 120 && d <= 3;
    const bucket = d <= 0 || big ? "HOY" : d === 1 ? "MAÑANA" : "ESTA SEMANA";
    const score = 100 - d * 8 + (t.priority ?? 2) * 6 + Math.min(min / 30, 6) + (t.status === "in_progress" ? 4 : 0);
    items.push({ bucket, level: d <= 1 ? "red" : d <= 3 ? "orange" : "yellow", title: t.kind === "entrega" ? `Entregar: ${t.title}` : t.title, subject: s?.name, color: s?.color, minutes: min,
      why: d < 0 ? `Vencida hace ${-d} d` : d === 0 ? "Vence hoy" : `Vence en ${d} d`, href: "/tasks", score });
  }
  // estudio: exámenes de los próximos 30 días con temas sin dominar
  const exams = all<any>("SELECT * FROM exams WHERE deleted=0 AND date>=? AND date<=? ORDER BY date", t0, addDays(t0, 30));
  let studyToday = 0;
  for (const e of exams) {
    const d = daysUntil(e.date, t0), s = subj.get(e.subject_id);
    const { topics } = examTopics(e.id, e.subject_id);
    const pending = topics.filter((t) => t.status === "not_started" || t.status === "summarized" || t.status === "in_progress");
    if (!pending.length && topics.length) continue;
    const next = pending[0];
    if (d <= 14 && next && studyToday < 2) {
      studyToday++;
      items.push({ bucket: "HOY", level: d <= 3 ? "red" : "orange", title: `Estudiar Tema ${next.number}${/^Tema \d+$/.test(next.title) ? "" : ": " + next.title}`, subject: s?.name, color: s?.color, minutes: 60,
        why: `Examen ${d === 0 ? "hoy" : "en " + d + " d"} · quedan ${pending.length} tema(s)`, href: "/syllabus", score: 90 - d * 3 });
    }
    items.push({ bucket: "ESTA SEMANA", level: d <= 7 ? "orange" : "yellow", title: `Preparar examen de ${s?.name}`, subject: s?.name, color: s?.color, minutes: Math.max(60, pending.length * 60),
      why: `Examen el ${e.date}${topics.length ? ` · ${pending.length}/${topics.length} temas pendientes` : " · temario sin confirmar"}`, href: "/exams", score: 70 - d });
  }
  const order = { "HOY": 0, "MAÑANA": 1, "ESTA SEMANA": 2 };
  return items.sort((a, b) => order[a.bucket] - order[b.bucket] || b.score - a.score);
}

/** Reparto de horas semanales proporcional a "carga pendiente × cercanía". */
export function studyPlan(totalHours?: number) {
  const hours = totalHours ?? Number(getSetting("weekly_hours") ?? 12);
  const t0 = today(), weekEnd = addDays(mondayOf(t0), 6);
  const weights = new Map<number, { name: string; color: string; w: number; why: string[] }>();
  const bump = (s: any, w: number, why: string) => {
    const c = weights.get(s.id) ?? { name: s.name as string, color: s.color as string, w: 0, why: [] as string[] };
    c.w += w; c.why.push(why); weights.set(s.id, c);
  };
  const subj = new Map(all<any>("SELECT id,name,color FROM subjects").map((s) => [s.id, s]));
  for (const e of all<any>("SELECT * FROM exams WHERE deleted=0 AND date>=? AND date<=?", t0, addDays(t0, 45))) {
    const d = daysUntil(e.date, t0), { topics } = examTopics(e.id, e.subject_id);
    const left = topics.length ? topics.reduce((a, t) => a + (1 - (TOPIC_STATUS[t.status]?.w ?? 0)), 0) : 3;
    bump(subj.get(e.subject_id), left * (1 + 14 / (d + 2)), `examen en ${d} d`);
  }
  for (const t of all<any>("SELECT * FROM tasks WHERE deleted=0 AND status!='done' AND due IS NOT NULL AND due<=?", weekEnd)) {
    if (subj.get(t.subject_id)) bump(subj.get(t.subject_id), ((t.est_minutes ?? 60) / 60) * 1.5, "tareas esta semana");
  }
  const sum = [...weights.values()].reduce((a, b) => a + b.w, 0) || 1;
  return [...weights.values()].map((v) => ({ ...v, hours: Math.max(0.5, Math.round(((v.w / sum) * hours) * 2) / 2) })).sort((a, b) => b.hours - a.hours);
}

export function upcomingBuckets() {
  const t0 = today();
  type I = { kind: "exam" | "task" | "event"; title: string; date: string; subject?: string; color?: string; href: string; time?: string | null };
  const items: I[] = [];
  const subj = new Map(all<any>("SELECT id,name,color FROM subjects").map((s) => [s.id, s]));
  for (const e of all<any>("SELECT * FROM exams WHERE deleted=0 AND date>=? AND date<=?", t0, addDays(t0, 30)))
    items.push({ kind: "exam", title: `Examen de ${subj.get(e.subject_id)?.name}`, date: e.date, subject: subj.get(e.subject_id)?.name, color: subj.get(e.subject_id)?.color, href: "/exams", time: e.time });
  for (const t of all<any>("SELECT * FROM tasks WHERE deleted=0 AND status!='done' AND due IS NOT NULL AND due<=?", addDays(t0, 30)))
    items.push({ kind: "task", title: t.title, date: t.due.slice(0, 10), subject: subj.get(t.subject_id)?.name, color: subj.get(t.subject_id)?.color, href: "/tasks", time: t.due.length > 10 ? t.due.slice(11, 16) : null });
  for (const e of all<any>("SELECT * FROM events WHERE deleted=0 AND kind!='class' AND start>=? AND start<=?", t0, addDays(t0, 30) + "T23:59"))
    items.push({ kind: "event", title: e.title, date: e.start.slice(0, 10), subject: subj.get(e.subject_id)?.name, color: subj.get(e.subject_id)?.color, href: "/calendar" });
  items.sort((a, b) => a.date.localeCompare(b.date));
  const mk = (label: string, level: string, f: (d: number) => boolean) => ({ label, level, items: items.filter((i) => f(daysUntil(i.date, t0))) });
  return [
    mk("MAÑANA", "red", (d) => d === 1), mk("EN 2-3 DÍAS", "orange", (d) => d >= 2 && d <= 3),
    mk("PRÓXIMA SEMANA", "yellow", (d) => d >= 4 && d <= 7), mk("MÁS ADELANTE", "gray", (d) => d > 7),
  ].filter((b) => b.items.length);
}

export const classesOn = (date: string) =>
  all<any>("SELECT e.*, s.name sname, s.color FROM events e LEFT JOIN subjects s ON s.id=e.subject_id WHERE e.deleted=0 AND e.kind='class' AND substr(e.start,1,10)=? ORDER BY e.start", date);

export const counts = () => ({
  subjects: get<any>("SELECT COUNT(*) c FROM subjects WHERE hidden=0")!.c,
  tasks: get<any>("SELECT COUNT(*) c FROM tasks WHERE deleted=0 AND status!='done'")!.c,
  exams: get<any>("SELECT COUNT(*) c FROM exams WHERE deleted=0 AND (date IS NULL OR date>=date('now','localtime'))")!.c,
  announcements: get<any>("SELECT COUNT(*) c FROM announcements WHERE category='important'")!.c,
  topics: get<any>("SELECT COUNT(*) c FROM topics")!.c,
  events: get<any>("SELECT COUNT(*) c FROM events WHERE deleted=0")!.c,
  unreadAnn: get<any>("SELECT COUNT(*) c FROM announcements WHERE read=0")!.c,
  unreadNotif: get<any>("SELECT COUNT(*) c FROM notifications WHERE read=0")!.c,
});
