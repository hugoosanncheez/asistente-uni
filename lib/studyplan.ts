import { all, get, getSetting, setSetting } from "./db";
import { addDays, daysUntil, fmtDate, mondayOf, parseYmd, today, termOf } from "./dates";
import { examTopics } from "./planner";

/** Configuración del plan (editable en Configuración). Horas en formato "HH:mm". */
export type StudyCfg = { gym: { on: boolean; start: string; end: string; days: number[] /* 0=domingo … 6=sábado */; /** días sueltos sin gimnasio (AAAA-MM-DD) */ skipDates?: string[] }; windowStart: string; windowEnd: string; /** hora a la que empiezas a estudiar sábados y domingos */ weekendStart: string; weekendEnd: string; /** comida y descanso del fin de semana */ weekendBreak: { start: string; end: string }; lunch: { start: string; end: string }; dinner: { start: string; end: string };
  dailyMaxMin: number; blockMin: number; breakMin: number; buffer: number;
  /** Días con clase por la tarde: hora a la que deja de estudiar para comer y coger el transporte a la uni */ travelStart: string;
  /** Tras la última clase: ¿te quedas a estudiar en la biblioteca? (hasta libraryUntil) y minutos de vuelta a casa */ library: boolean; libraryUntil: string; homeMin: number; /** días (0=domingo … 6=sábado) en que NO se estudia después de la última clase */ noStudyAfterClassDays?: number[];
  /** clases a las que vas: [día de la semana, hora de inicio]; si se define, el resto de clases no cuentan (ni ocupan el plan ni avisan) */ attendClasses?: [number, string][];
  /** de lunes a viernes vas a la uni: comes y viajas desde travelStart y estudias allí desde esta hora */ uniStudyStart?: string;
  /** hora del test de Nova de lunes a jueves (al llegar a la uni, antes de estudiar) */ novaWeekday?: string;
  /** días libres (AAAA-MM-DD): ese día no hay estudio ni Nova (ni el plan fijado a mano); el tema de Nova pasa al siguiente día */ offDates?: string[];
  /** excepciones: días (AAAA-MM-DD) en que sí estudias después de la última clase aunque sea viernes */ studyAfterClassDates?: string[];
  /** ocultar gimnasio, comidas y transporte en el plan y en el reloj */ hideRoutine?: boolean;
  /** sesiones de estudio para recolocar al marcar ✓: [[inicio, fin], …] (por defecto 10:00–14:00 y 16:00–21:00) */ sessions?: [string, string][];
  /** sesiones de un día concreto (AAAA-MM-DD), p. ej. un viernes con clase por la tarde */ sessionsByDate?: Record<string, [string, string][]>; };
export const DEFAULT_CFG: StudyCfg = { gym: { on: true, start: "08:00", end: "10:00", days: [1, 2, 3, 4, 5, 6, 0] }, windowStart: "08:00", windowEnd: "22:00", weekendStart: "10:00", weekendEnd: "21:00", weekendBreak: { start: "13:00", end: "16:00" }, lunch: { start: "14:00", end: "15:00" }, dinner: { start: "21:00", end: "22:00" },
  dailyMaxMin: 300, blockMin: 90, breakMin: 15, buffer: 10, travelStart: "13:20", library: true, libraryUntil: "20:40", homeMin: 20, noStudyAfterClassDays: [5] };
export const studyCfg = (): StudyCfg => { try { const c = JSON.parse(getSetting("study_cfg") ?? "{}"); return { ...DEFAULT_CFG, ...c, gym: { ...DEFAULT_CFG.gym, ...(c.gym ?? {}) }, weekendBreak: { ...DEFAULT_CFG.weekendBreak, ...(c.weekendBreak ?? {}) } }; } catch { return DEFAULT_CFG; } };

const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
type Iv = { s: number; e: number; label: string; kind: "gym" | "meal" | "class" | "exam" | "trip" | "off" };

export type Block = { start: string; end: string; minutes: number; subjectId: number; subject: string; color: string; what: string; why: string; where?: string; /** hora de inicio alternativa («16:00 o 17:00») */ startAlt?: string; custom?: boolean; mark?: Mark; note?: string };
/** Plan fijado a mano (setting `study_custom`): { "AAAA-MM-DD": [{ start, end, startAlt?, subject_id, what, why }] } */
export type CustomBlock = { start: string; end: string; startAlt?: string; subject_id: number; what: string; why?: string };
export const customPlan = (): Record<string, CustomBlock[]> => { try { return JSON.parse(getSetting("study_custom") ?? "{}"); } catch { return {}; } };

/** Marcas del usuario en cada bloque (setting `study_marks`): ✓ hecho · ✗ no hecho. Clave = día|hora|asignatura */
export type Mark = "done" | "missed";
export const blockKey = (date: string, start: string, subjectId: number) => `${date}|${start}|${subjectId}`;
export const studyMarks = (): Record<string, Mark> => { try { return JSON.parse(getSetting("study_marks") ?? "{}"); } catch { return {}; } };

/** «Tema 3 · 3.2 Preferencias…» para temas por puntos; «Tema 3: Título» para temas sueltos. */
const topicText = (t: any) => { const m = String(t.title).match(/^(\d+)\.(\d+|P)\s+/); return m ? `Tema ${m[1]} · ${t.title.replace(/^\d+\.P\s+/, "")}` : `Tema ${t.number}${/^Tema \d+$/.test(t.title) || /^Bloque/.test(t.title) ? "" : ": " + t.title}`; };
const isReview = (w: string) => /^(último\s+)?repaso/i.test(w.trim());

/**
 * Plan fijado a mano con las marcas aplicadas. Un bloque ✗ no se pierde: su contenido pasa al siguiente bloque de la misma
 * asignatura (antes de su examen) y todo lo demás se corre un bloque. Para que quepa, se usan antes los bloques de solo repaso;
 * si aun así sobra, se junta en el último bloque antes del examen. Se calcula al vuelo: quitar la marca deja el plan como estaba.
 */
export function effectiveCustom(): Record<string, (CustomBlock & { mark?: Mark; note?: string })[]> {
  const custom = customPlan(), marks = studyMarks();
  const out: Record<string, (CustomBlock & { mark?: Mark; note?: string })[]> = {};
  const flat: { date: string; b: CustomBlock & { mark?: Mark; note?: string } }[] = [];
  for (const [date, bs] of Object.entries(custom)) { out[date] = bs.map((b) => ({ ...b, mark: marks[blockKey(date, b.start, b.subject_id)] })); for (const b of out[date]) flat.push({ date, b }); }
  flat.sort((x, y) => (x.date + x.b.start).localeCompare(y.date + y.b.start));
  const exams = all<any>("SELECT subject_id, date FROM exams WHERE deleted=0 AND date IS NOT NULL ORDER BY date");
  const segOf = (sid: number, date: string) => exams.find((e) => e.subject_id === sid && e.date >= date)?.date ?? "∞";
  const segs = new Map<string, typeof flat>();
  for (const f of flat) { const k = `${f.b.subject_id}|${segOf(f.b.subject_id, f.date)}`; (segs.get(k) ?? segs.set(k, []).get(k)!).push(f); }
  for (const list of segs.values()) {
    if (!list.some((f) => f.b.mark === "missed")) continue;
    const q: string[] = [];
    list.forEach((f, i) => {
      if (/^❌/.test(f.b.what.trim())) return; // ya replanificado a mano: no se vuelve a arrastrar
      q.push(f.b.what);
      const last = i === list.length - 1;
      if (f.b.mark === "missed") {
        f.b.what = q[0];
        f.b.note = last ? "⚠️ No quedan más bloques antes del examen: esto queda pendiente." : "Pasa al siguiente bloque de esta asignatura.";
        return;
      }
      let skipped = 0;
      while (q.length > 1 && isReview(q[0])) { q.shift(); skipped++; }
      const was = f.b.what;
      f.b.what = q.shift()!;
      if (last && q.length) {
        const rest = q.filter((w) => !isReview(w)), droppedReview = rest.length < q.length;
        if (rest.length) f.b.what += " + " + rest.join(" + ");
        if (droppedReview || isReview(was)) f.b.what += " (repaso final solo si da tiempo)";
        f.b.note = rest.length ? "⚠️ No cabía todo antes del examen: lo que faltaba se ha juntado aquí." : "Replanificado: el repaso final se ha usado para recuperar.";
        q.length = 0;
      }
      else if (f.b.what !== was) f.b.note = skipped ? "Replanificado (se ha usado un bloque de repaso para recuperar)." : "Replanificado por un bloque no hecho.";
    });
  }
  return out;
}
export type Day = { date: string; fixed: Iv[]; blocks: Block[]; freeMinutes: number; studyMinutes: number };
export type Plan = { weekStart: string; days: Day[]; perSubject: { id: number; name: string; color: string; minutes: number; blocks: number; why: string[] }[]; freeMinutes: number; studyMinutes: number };

/** Resta intervalos ocupados a una ventana y devuelve los huecos libres. */
const weekdayOf = (date: string) => ![0, 6].includes(parseYmd(date).getDay());
function freeSlots(win: [number, number], busy: Iv[], buffer: number): [number, number][] {
  const occ = busy.map((b) => [Math.max(win[0], b.s - (b.kind === "class" || b.kind === "exam" ? buffer : 0)), Math.min(win[1], b.e + (b.kind === "class" || b.kind === "exam" ? buffer : 0))] as [number, number])
    .filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = []; let cur = win[0];
  for (const [s, e] of occ) { if (s > cur) out.push([cur, s]); cur = Math.max(cur, e); }
  if (cur < win[1]) out.push([cur, win[1]]);
  return out;
}

/** Plan semanal automático: reparte tus huecos libres entre las asignaturas del cuatrimestre según exámenes, tareas y temas pendientes. */
export function buildStudyPlan(anyDateInWeek: string = today()): Plan {
  const cfg = studyCfg(), t0 = today(), weekStart = mondayOf(anyDateInWeek), term = termOf(weekStart);
  const subjects = all<any>("SELECT * FROM subjects WHERE (term=? OR term IS NULL) AND hidden=0 ORDER BY code", term);
  const weekEnd = addDays(weekStart, 6);

  // ---- pesos por asignatura (transparentes) ----
  const info = new Map<number, { w: number; why: string[]; topics: { text: string; why: string; exam: string }[]; syl: { text: string; url?: string }[]; tasks: { text: string; due: string }[] }>();
  for (const s of subjects) info.set(s.id, { w: 1, why: [], topics: [], syl: [], tasks: [] });
  for (const e of all<any>("SELECT * FROM exams WHERE deleted=0 AND date IS NOT NULL AND date>=? AND date<=?", weekStart > t0 ? weekStart : t0, addDays(weekStart, 60))) {
    const i = info.get(e.subject_id); if (!i) continue;
    const d = daysUntil(e.date, weekStart > t0 ? weekStart : t0), { topics } = examTopics(e.id, e.subject_id);
    const pend = topics.filter((t) => t.status === "not_started" || t.status === "summarized" || t.status === "in_progress");
    // un examen solo pesa por los días de la semana que quedan antes de él (si es el lunes, casi nada de la semana es para él)
    const from = weekStart > t0 ? weekStart : t0, share = Math.min(1, (daysUntil(e.date, from) + 1) / (daysUntil(weekEnd, from) + 1));
    i.w += (pend.length || (topics.length ? 0 : 3)) * (1 + 14 / (Math.max(d, 0) + 2)) * share;
    i.why.push(`${e.kind ?? "examen"} el ${e.date}`);
    for (const t of pend) i.topics.push({ text: topicText(t), why: `${e.kind ?? "Examen"} el ${e.date}${t.url ? ` · Estudiando con: ${t.url}` : ""}`, exam: e.date });
    if (!topics.length) i.topics.push({ text: "Repasar apuntes y ejercicios", why: `${e.kind ?? "Examen"} el ${e.date} (temario sin confirmar)`, exam: e.date });
  }
  for (const t of all<any>("SELECT * FROM tasks WHERE deleted=0 AND status!='done' AND due IS NOT NULL AND substr(due,1,10)<=?", addDays(weekEnd, 7))) {
    const i = info.get(t.subject_id); if (!i) continue;
    i.w += ((t.est_minutes ?? 60) / 60) * 1.5; i.tasks.push({ text: t.title, due: t.due.slice(0, 10) }); i.why.push("tarea " + t.title.slice(0, 30));
  }
  for (const s of subjects) { // temas sin dominar: avance del temario (sirve cuando no hay examen próximo o ya ha pasado)
    const i = info.get(s.id)!;
    for (const t of all<any>("SELECT * FROM topics WHERE subject_id=? AND status IN ('not_started','summarized','in_progress') ORDER BY number LIMIT 6", s.id)) i.syl.push({ text: topicText(t), url: t.url ?? undefined });
  }

  // ---- huecos por día ----
  const days: Day[] = [];
  const events = all<any>("SELECT * FROM events WHERE deleted=0 AND kind='class' AND substr(start,1,10) BETWEEN ? AND ?", weekStart, weekEnd);
  const exams = all<any>("SELECT e.*, s.name sname FROM exams e JOIN subjects s ON s.id=e.subject_id WHERE e.deleted=0 AND e.date BETWEEN ? AND ? AND e.time IS NOT NULL", weekStart, weekEnd);
  const now = new Date(); const nowMin = now.getHours() * 60 + now.getMinutes();
  const wins = new Map<string, [number, number]>();
  for (let k = 0; k < 7; k++) {
    const date = addDays(weekStart, k), fixed: Iv[] = [];
    if (cfg.gym.on && cfg.gym.days.includes(parseYmd(date).getDay()) && !(cfg.gym.skipDates ?? []).includes(date)) fixed.push({ s: toMin(cfg.gym.start), e: toMin(cfg.gym.end), label: "Gimnasio", kind: "gym" });
    if ((cfg.offDates ?? []).includes(date)) { fixed.push({ s: toMin(weekdayOf(date) ? cfg.windowStart : cfg.weekendStart), e: toMin(weekdayOf(date) ? cfg.windowEnd : cfg.weekendEnd), label: "Día libre: hoy no estudias ni haces Nova", kind: "off" }); days.push({ date, fixed, blocks: [], freeMinutes: 0, studyMinutes: 0 }); continue; }
    const dayClasses = events.filter((x) => x.start.slice(0, 10) === date && attendsClass(x.start, cfg));
    const firstAfternoon = Math.min(...dayClasses.map((x) => toMin(x.start.slice(11, 16))).filter((m) => m >= 14 * 60 + 30), Infinity);
    const weekday = ![0, 6].includes(parseYmd(date).getDay());
    // entre semana vas a la uni: comes y viajas desde travelStart y estudias allí desde uniStudyStart (o hasta la primera clase)
    if (weekday && cfg.uniStudyStart) fixed.push({ s: toMin(cfg.travelStart), e: Math.min(firstAfternoon, toMin(cfg.uniStudyStart)), label: `Comer y transporte a la uni (llegas sobre las ${hhmm(toMin(cfg.travelStart) + 90)})`, kind: "meal" });
    else if (firstAfternoon < Infinity) fixed.push({ s: toMin(cfg.travelStart), e: firstAfternoon, label: `Comer y transporte a la uni (salgo a las ${hhmm(toMin(cfg.travelStart) + 40)})`, kind: "meal" }); // día con clase de tarde: se estudia hasta travelStart
    else if ([0, 6].includes(parseYmd(date).getDay())) fixed.push({ s: toMin(cfg.weekendBreak.start), e: toMin(cfg.weekendBreak.end), label: "Comida y descanso", kind: "meal" });
    else fixed.push({ s: toMin(cfg.lunch.start), e: toMin(cfg.lunch.end), label: "Comida", kind: "meal" });
    fixed.push({ s: toMin(cfg.dinner.start), e: toMin(cfg.dinner.end), label: "Cena", kind: "meal" });
    for (const e of dayClasses) fixed.push({ s: toMin(e.start.slice(11, 16)), e: toMin((e.end ?? e.start).slice(11, 16)) || toMin(e.start.slice(11, 16)) + 120, label: e.title + (e.variant === "practice" ? " (prácticas)" : ""), kind: "class" });
    for (const e of exams.filter((x) => x.date === date)) fixed.push({ s: toMin(e.time), e: toMin(e.time) + 120, label: "Examen " + e.sname, kind: "exam" });
    fixed.sort((a, b) => a.s - b.s);
    const weekend = [0, 6].includes(parseYmd(date).getDay());
    let win: [number, number] = [toMin(weekend ? cfg.weekendStart : cfg.windowStart), toMin(weekend ? cfg.weekendEnd : cfg.windowEnd)];
    const lastClassEnd = dayClasses.length ? Math.max(...fixed.filter((f) => f.kind === "class").map((f) => f.e)) : 0;
    const classDay = firstAfternoon < Infinity;
    // día con clase: tras la última clase solo se estudia si te quedas en la biblioteca (y hasta la hora límite)
    if (classDay) win = [win[0], cfg.library && !(cfg.noStudyAfterClassDays ?? [5]).includes(parseYmd(date).getDay()) ? Math.min(win[1], toMin(cfg.libraryUntil)) : Math.min(win[1], lastClassEnd)];
    if (date < t0) { days.push({ date, fixed, blocks: [], freeMinutes: 0, studyMinutes: 0 }); continue; } // (los días con plan fijado se rellenan abajo)
    if (date === t0) win = [Math.max(win[0], Math.ceil((nowMin + 10) / 15) * 15), win[1]];
    wins.set(date, win);
    const free = freeSlots(win, fixed, cfg.buffer).filter(([s, e]) => e - s >= 45);
    days.push({ date, fixed, blocks: [], freeMinutes: free.reduce((a, [s, e]) => a + e - s, 0), studyMinutes: 0 });
    (days[days.length - 1] as any)._free = free; (days[days.length - 1] as any)._meta = { classDay, lastClassEnd };
  }

  // ---- reparto ----
  const total = [...info.values()].reduce((a, b) => a + b.w, 0) || 1;
  const capacity = days.reduce((a, d) => a + Math.min(d.freeMinutes, cfg.dailyMaxMin), 0);
  const target = new Map<number, number>(); // minutos objetivo por asignatura
  for (const s of subjects) target.set(s.id, Math.max(60, Math.round(((info.get(s.id)!.w / total) * capacity) / 15) * 15));
  const given = new Map<number, number>(), ptr = new Map<number, number>(), perWhy = new Map<number, Set<string>>();
  const custom = effectiveCustom(), marks = studyMarks(), subjById = new Map(all<any>("SELECT id,name,color FROM subjects").map((s) => [s.id, s]));
  for (const d of days) {
    if ((cfg.offDates ?? []).includes(d.date)) continue; // día libre: nada, ni el plan fijado a mano
    // días con plan fijado a mano: se usan esos bloques tal cual (aunque coincidan con clases) y no se reparte nada más
    // ni siquiera un plan fijado a mano pone estudio tras la última clase en los días sin estudio (viernes)
    const noStudyFrom = (cfg.noStudyAfterClassDays ?? [5]).includes(parseYmd(d.date).getDay()) && !(cfg.studyAfterClassDates ?? []).includes(d.date) ? Math.max(0, ...d.fixed.filter((f) => f.kind === "class").map((f) => f.e)) : 0;
    const fixedPlan = custom[d.date]?.filter((c) => !noStudyFrom || toMin(c.start) < noStudyFrom);
    if (fixedPlan?.length) {
      delete (d as any)._free; delete (d as any)._meta;
      d.blocks = fixedPlan.map((c) => { const s = subjById.get(c.subject_id) ?? { name: "Estudio", color: "#888" }; const m = toMin(c.end) - toMin(c.start);
        return { start: c.start, end: c.end, minutes: m, subjectId: c.subject_id, subject: s.name, color: s.color, what: c.what, why: c.why ?? "plan fijado", startAlt: c.startAlt, custom: true, mark: c.mark, note: c.note }; });
      d.studyMinutes = d.blocks.reduce((a, b) => a + b.minutes, 0);
      for (const b of d.blocks) { given.set(b.subjectId, (given.get(b.subjectId) ?? 0) + b.minutes); (perWhy.get(b.subjectId) ?? perWhy.set(b.subjectId, new Set()).get(b.subjectId)!).add(b.why); }
      continue;
    }
    const free: [number, number][] = (d as any)._free ?? []; delete (d as any)._free;
    const examTomorrow = new Set(exams.filter((e) => e.date === addDays(d.date, 1)).map((e) => e.subject_id));
    let used = 0, last = -1;
    for (const [s0, e0] of free) {
      let cur = s0;
      while (e0 - cur >= 45 && used < cfg.dailyMaxMin) {
        const len = Math.min(cfg.blockMin, e0 - cur, cfg.dailyMaxMin - used);
        if (len < 45) break;
        // elegir la asignatura con más minutos pendientes (evita repetir la anterior y favorece exámenes de mañana)
        const cand = subjects.map((s) => {
          const i = info.get(s.id)!, todayMin = d.blocks.filter((b) => b.subjectId === s.id).reduce((a, b) => a + b.minutes, 0);
          const pending = (target.get(s.id) ?? 0) - (given.get(s.id) ?? 0);
          const dueBonus = i.tasks.some((t) => t.due >= d.date && daysUntil(t.due, d.date) <= 3) ? 60 : 0;
          const dead = i.topics.length > 0 && !i.topics.some((t) => t.exam >= d.date) && !i.syl.length; // su examen ya habrá pasado y no hay más temario
          const spent = i.topics.length > 0 && !i.topics.some((t) => t.exam >= d.date); // su examen ya habrá pasado
          return { s, score: pending + dueBonus + (examTomorrow.has(s.id) ? 400 : 0) - (s.id === last ? 45 : 0) - todayMin * 0.6 - (dead ? 500 : spent ? 140 : 0), pending };
        }).filter((c) => c.pending > 0).sort((a, b) => b.score - a.score)[0];
        if (!cand) break;
        const i = info.get(cand.s.id)!, urgent = i.tasks.filter((t) => t.due >= d.date).sort((a, b) => a.due.localeCompare(b.due))[0];
        const p = ptr.get(cand.s.id) ?? 0; let what: string, why: string;
        // si hay un examen de esta asignatura igual de cerca o antes que la tarea, manda el examen (p. ej. el día antes del control)
        const examFirst = i.topics.some((t) => t.exam >= d.date && (!urgent || t.exam <= urgent.due));
        if (urgent && daysUntil(urgent.due, d.date) <= 3 && !examFirst) { what = `Tarea: ${urgent.text}`; why = `vence el ${fmtDate(urgent.due)}`; }
        else {
          const live = i.topics.filter((t) => t.exam >= d.date); // solo temas de exámenes que aún no han pasado
          if (live.length) { const tp = live[p % live.length]; ptr.set(cand.s.id, p + 1); what = studyKind(cur, tp.text); why = tp.why.replace(/ el (\d{4}-\d{2}-\d{2})/, (_, x) => ` en ${daysUntil(x, d.date)} d`); }
          else if (i.syl.length) { const tp = i.syl[p % i.syl.length]; ptr.set(cand.s.id, p + 1); what = studyKind(cur, tp.text); why = "avance del temario" + (tp.url ? ` · Estudiando con: ${tp.url}` : ""); }
          else { what = "Repaso y ejercicios"; why = "mantener el ritmo"; }
        }
        { const mark = marks[blockKey(d.date, hhmm(cur), cand.s.id)];
        d.blocks.push({ start: hhmm(cur), end: hhmm(cur + len), minutes: len, subjectId: cand.s.id, subject: cand.s.name, color: cand.s.color, what, why, mark, note: mark === "missed" ? "Los temas siguen pendientes: el plan automático los vuelve a repartir en los próximos días." : undefined }); }
        given.set(cand.s.id, (given.get(cand.s.id) ?? 0) + len); used += len; last = cand.s.id;
        (perWhy.get(cand.s.id) ?? perWhy.set(cand.s.id, new Set()).get(cand.s.id)!).add(why);
        cur += len + cfg.breakMin;
      }
    }
    d.studyMinutes = used;
    const meta = (d as any)._meta as { classDay: boolean; lastClassEnd: number } | undefined; delete (d as any)._meta;
    if (meta?.classDay) {
      for (const b of d.blocks) if (toMin(b.start) >= meta.lastClassEnd) b.where = "📚 Biblioteca (tras la clase)";
      const lastEnd = Math.max(meta.lastClassEnd, ...d.blocks.map((b) => toMin(b.end)));
      d.fixed.push({ s: lastEnd, e: lastEnd + cfg.homeMin, label: `Vuelta a casa (llego a las ${hhmm(lastEnd + cfg.homeMin)})`, kind: "trip" });
      d.fixed.sort((a, b) => a.s - b.s);
    }
  }
  addNovaBlocks(days, wins, marks, cfg);
  const perSubject = subjects.map((s) => ({ id: s.id, name: s.name, color: s.color, minutes: given.get(s.id) ?? 0, blocks: days.reduce((a, d) => a + d.blocks.filter((b) => b.subjectId === s.id).length, 0), why: [...(perWhy.get(s.id) ?? [])].slice(0, 3) }))
    .sort((a, b) => b.minutes - a.minutes);
  // no mostrar la rutina (gimnasio, comidas, transporte, vuelta a casa): lo decide el propio usuario cuándo empieza y para de estudiar
  if (cfg.hideRoutine) for (const d of days) d.fixed = d.fixed.filter((f) => !["gym", "meal", "trip"].includes(f.kind));
  return { weekStart, days, perSubject, freeMinutes: days.reduce((a, d) => a + d.freeMinutes, 0), studyMinutes: days.reduce((a, d) => a + d.studyMinutes, 0) };
}
void get;

/** Estudias mejor por la mañana: por la mañana teoría (entender y memorizar); por la tarde, ejercicios y práctica. */
const studyKind = (startMin: number, topic: string) => (startMin < 14 * 60 ? `Teoría (entender y memorizar) · ${topic}` : `Ejercicios y práctica · ${topic}`);

/** ¿Vas a esta clase? (ajuste attendClasses: [día de la semana, hora]; sin ajuste, a todas) */
export function attendsClass(start: string, cfg: StudyCfg = studyCfg()) {
  if ((cfg as any).skipClassDates?.includes(start.slice(0, 10))) return false;
  if (!cfg.attendClasses) return true;
  const d = parseYmd(start.slice(0, 10)).getDay(), t = start.slice(11, 16);
  return cfg.attendClasses.some(([wd, h]) => wd === d && h === t);
}

/**
 * Un test de Nova al día (carnet de conducir), en orden: leer el tema y hacer su test. Va siempre fuera de tu tiempo de estudio:
 * siempre antes de las 21: entre semana al llegar a la uni (antes de estudiar) y los fines de semana al acabar de estudiar. No hay los viernes
 * (franja sin estudio). Un ✗ pasa ese tema al siguiente día de Nova.
 * La cola está en el ajuste `nova_queue`: { subject_id, from, minutes, temas: [números de tema], read: { tema: qué leer del libro } }.
 */
function addNovaBlocks(days: Day[], wins: Map<string, [number, number]>, marks: Record<string, Mark>, cfg: StudyCfg) {
  let q: { subject_id: number; from: string; minutes: number; temas: number[]; read?: Record<string, string> };
  try { q = JSON.parse(getSetting("nova_queue") ?? "null"); } catch { return; }
  if (!q?.temas?.length) return;
  const markOf = (date: string) => Object.entries(marks).find(([k]) => k.startsWith(date + "|") && k.endsWith("|" + q.subject_id))?.[1];
  const s = get<any>("SELECT id,name,color FROM subjects WHERE id=?", q.subject_id); if (!s) return;
  const novaDay = (date: string) => date >= q.from && !(cfg.offDates ?? []).includes(date) && !(cfg.noStudyAfterClassDays ?? [5]).includes(parseYmd(date).getDay());
  for (const d of days) {
    if (!novaDay(d.date) || d.blocks.some((b) => b.subjectId === q.subject_id)) continue;
    // tema que toca: uno por día de Nova desde `from`, menos los días marcados ✗ (ese tema se repite el siguiente)
    let idx = 0;
    for (let x = q.from; x < d.date; x = addDays(x, 1)) if (novaDay(x) && markOf(x) !== "missed") idx++;
    if (idx >= q.temas.length) continue;
    if (!wins.get(d.date)) continue;
    // fuera de tu tiempo de estudio y antes de las 21: fines de semana al acabar de estudiar; entre semana al llegar a la uni,
    // antes de empezar a estudiar (novaWeekday). En día de examen, después del examen.
    const lastStudy = Math.max(0, ...d.blocks.map((b) => toMin(b.end)));
    const examEnd = Math.max(0, ...d.fixed.filter((f) => f.kind === "exam").map((f) => f.e));
    let st = [0, 6].includes(parseYmd(d.date).getDay()) ? (lastStudy || toMin(cfg.weekendEnd)) + 10 : toMin(cfg.novaWeekday ?? "14:50");
    if (examEnd && st < examEnd) st = examEnd + 15;
    const n = q.temas[idx], t = get<any>("SELECT title,url FROM topics WHERE subject_id=? AND number=?", q.subject_id, n);
    const mark = markOf(d.date);
    d.blocks.push({ start: hhmm(st), end: hhmm(st + q.minutes), minutes: q.minutes, subjectId: s.id, subject: s.name, color: s.color,
      what: (([rd, upd]) => `Hacer test del Tema ${n} (Nova): leer ${rd} y hacer el ${(t?.title ?? `Test ${1000 + n}`).split(" · Leer:")[0]}${upd ? ` · ⚠️${upd}` : ""}`)((q.read?.[n] ?? "el tema").split(" · ⚠️")), why: "Carnet de conducir · Nova → Test de colección → Temáticos (nova.elportaldelalumno.com)" + (t?.url ? ` · Estudiando con: ${t.url}` : ""),
      mark, note: mark === "missed" ? "Pasa a mañana." : undefined });
    d.blocks.sort((a, b) => a.start.localeCompare(b.start));
    d.studyMinutes += q.minutes;
  }
}

/**
 * Al marcar ✓ un bloque de HOY de un día con plan fijado: el bloque termina ahora y los bloques que le siguen en la misma
 * sesión de estudio (sin un descanso largo entre medias, como la comida) se mueven para empezar desde esta hora, cada uno
 * con su misma duración. Las marcas de los bloques movidos se mueven con ellos.
 */
export function reflowAfterDone(key: string, at: Date = new Date()) {
  const [date, start, sid] = key.split("|");
  if (date !== today()) return;
  const custom = customPlan(), day = custom[date];
  if (!day?.length) return;
  const blocks = [...day].sort((a, b) => a.start.localeCompare(b.start));
  const i = blocks.findIndex((b) => b.start === start && String(b.subject_id) === sid);
  if (i < 0) return;
  const nowMin = at.getHours() * 60 + at.getMinutes();
  const oldStart = toMin(blocks[i].start), oldEnd = toMin(blocks[i].end);
  if (nowMin === oldEnd) return;
  const marks = studyMarks();
  // para poder deshacerlo si quitas el ✓ (p. ej. si lo marcaste sin querer): copia de todo el plan y las marcas
  const snapshot = { custom: JSON.parse(JSON.stringify(custom)), marks: { ...marks }, ticked: key, movedTo: key };
  // si lo acabas antes de su hora de inicio, el bloque se coloca justo antes de ahora (con su duración) y su ✓ va con él
  if (nowMin <= oldStart) {
    const ns = hhmm(Math.max(0, nowMin - (oldEnd - oldStart))), k = blockKey(date, blocks[i].start, blocks[i].subject_id);
    if (marks[k]) { marks[blockKey(date, ns, blocks[i].subject_id)] = marks[k]; delete marks[k]; }
    blocks[i].start = ns;
  }
  snapshot.movedTo = blockKey(date, blocks[i].start, blocks[i].subject_id);
  setSetting("study_reflow_undo", JSON.stringify(snapshot));
  blocks[i].end = hhmm(nowMin);
  // lo que queda del día se vuelve a colocar desde ahora en las sesiones de estudio
  const next = { ...custom, [date]: blocks.slice(0, i + 1) };
  packFrom(next, marks, date, nowMin, blocks.slice(i + 1));
  setSetting("study_custom", JSON.stringify(next));
  setSetting("study_marks", JSON.stringify(marks));
}

/**
 * Coloca los bloques en orden desde `from` en las sesiones de estudio: mañana hasta las 14:00 y tarde de 16:00 a 21:00
 * (cfg.sessions). Lo que no cabe en la mañana pasa a la tarde; lo que no cabe en el día pasa al principio del día siguiente
 * con plan fijado (sin entrar en un día con examen, ni en días libres). Cada bloque conserva su duración y su marca.
 */
export function packFrom(custom: Record<string, CustomBlock[]>, marks: Record<string, Mark>, date: string, from: number, queue: CustomBlock[], depth = 0, lateEnd?: number) {
  const cfg = studyCfg(), ses = (cfg.sessionsByDate?.[date] ?? cfg.sessions ?? [["10:00", "14:00"], ["16:00", "21:00"]]).map(([a, b]) => [toMin(a), lateEnd !== undefined && toMin(b) > lateEnd && toMin(a) < lateEnd ? lateEnd : toMin(b)] as [number, number]);
  const placed: CustomBlock[] = [], over: CustomBlock[] = [];
  let t = from;
  for (const b of queue) {
    const dur = Math.max(10, toMin(b.end) - toMin(b.start)), oldKey = blockKey(date, b.start, b.subject_id), mk = marks[oldKey];
    let s = -1;
    if (!over.length) for (const [a, z] of ses) { const st = Math.max(t, a); if (st + dur <= z) { s = st; break; } }
    if (s < 0) { if (mk) delete marks[oldKey]; over.push(b); continue; } // una vez que algo no cabe, lo demás va detrás (se mantiene el orden)
    if (mk) { delete marks[oldKey]; marks[blockKey(date, hhmm(s), b.subject_id)] = mk; }
    placed.push({ ...b, start: hhmm(s), end: hhmm(s + dur) }); t = s + dur;
  }
  custom[date] = [...(custom[date] ?? []), ...placed].sort((x, y) => x.start.localeCompare(y.start));
  if (!over.length) return;
  // lo que sobra va al día siguiente con plan (antes de un examen, nunca dentro del día del examen)
  const exams = new Set(all<any>("SELECT date FROM exams WHERE deleted=0 AND date IS NOT NULL").map((r) => r.date as string));
  let nd = addDays(date, 1);
  while ((cfg.offDates ?? []).includes(nd)) nd = addDays(nd, 1);
  if (depth > 6 || exams.has(nd) || !custom[nd]) { // no hay sitio: se quedan al final del día, tras las 21:00
    let tt = Math.max(t, ses[ses.length - 1][1]);
    for (const b of over) { const dur = Math.max(10, toMin(b.end) - toMin(b.start)); custom[date].push({ ...b, start: hhmm(Math.min(tt, 23 * 60)), end: hhmm(Math.min(tt + dur, 23 * 60 + 59)), note: "⚠️ No cabía en tu horario: hazlo cuando puedas." } as any); tt += dur; }
    return;
  }
  const rest = [...custom[nd]].sort((x, y) => x.start.localeCompare(y.start)).filter((b) => !marks[blockKey(nd, b.start, b.subject_id)]);
  const keep = custom[nd].filter((b) => marks[blockKey(nd, b.start, b.subject_id)]);
  custom[nd] = keep;
  packFrom(custom, marks, nd, toMin((cfg.sessionsByDate?.[nd] ?? cfg.sessions ?? [["10:00", "14:00"]])[0][0]), [...over, ...rest], depth + 1, lateEnd);
}

/** Quitar el ✓ que acabas de poner deshace la recolocación que hizo (vuelven las horas de antes, sin ese ✓). */
export function undoReflow(key: string) {
  let u: { custom: Record<string, CustomBlock[]>; marks: Record<string, Mark>; ticked: string; movedTo: string } | null = null;
  try { u = JSON.parse(getSetting("study_reflow_undo") ?? "null"); } catch {}
  if (!u || !u.custom || u.movedTo !== key) { resequenceFrom(key); return; }
  const marks = { ...u.marks }; delete marks[u.ticked];
  setSetting("study_custom", JSON.stringify(u.custom));
  setSetting("study_marks", JSON.stringify(marks));
  setSetting("study_reflow_undo", "null");
}

/** Un bloque desmarcado que se quedó cortado (menos de 10 min) vuelve a 15 min y los siguientes de la sesión van seguidos. */
function resequenceFrom(key: string) {
  const [date, start, sid] = key.split("|"), custom = customPlan(), day = custom[date];
  if (!day?.length) return;
  const blocks = [...day].sort((a, b) => a.start.localeCompare(b.start));
  const i = blocks.findIndex((b) => b.start === start && String(b.subject_id) === sid);
  if (i < 0 || toMin(blocks[i].end) - toMin(blocks[i].start) >= 10) return;
  const marks = studyMarks();
  let t = toMin(blocks[i].start) + 15, prevOldEnd = toMin(blocks[i].end);
  blocks[i].end = hhmm(t);
  for (let j = i + 1; j < blocks.length; j++) {
    const b = blocks[j], s = toMin(b.start), e = toMin(b.end);
    if (s - prevOldEnd > 30) break;
    prevOldEnd = e;
    const d = Math.max(15, e - s), oldKey = blockKey(date, b.start, b.subject_id), newKey = blockKey(date, hhmm(t), b.subject_id);
    if (marks[oldKey] && oldKey !== newKey) { marks[newKey] = marks[oldKey]; delete marks[oldKey]; }
    b.start = hhmm(t); b.end = hhmm(t + d); t += d;
  }
  setSetting("study_custom", JSON.stringify({ ...custom, [date]: blocks }));
  setSetting("study_marks", JSON.stringify(marks));
}
