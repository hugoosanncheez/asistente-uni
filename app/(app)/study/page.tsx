import Link from "next/link";
import { all } from "@/lib/db";
import { buildStudyPlan, hhmm, studyCfg, blockKey } from "@/lib/studyplan";
import { StudyMarkButtons } from "@/components/StudyMarkButtons";
import { TOPIC_STATUS } from "@/lib/planner";
import { addDays, today, fmtLong, daysUntil, parseYmd, relDays, urgency } from "@/lib/dates";
import { PageHead, Empty } from "@/components/ui";
import { AutoLink } from "@/components/AutoLink";

const ICON = { gym: "🏋️", meal: "🍽️", class: "🎓", exam: "🧠", trip: "🚌", off: "🚫" } as const;
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`);
const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
/** píxeles por hora en el calendario */
const PX = 52;

/** Plan de estudio por días: un día cada vez, con flechas para pasar al anterior o al siguiente. */
export default async function Study({ searchParams }: { searchParams: Promise<{ day?: string; week?: string; w?: string }> }) {
  const sp = await searchParams, t0 = today();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? "") ? sp.day! : (sp.week ?? sp.w ?? t0);
  const plan = buildStudyPlan(day), cfg = studyCfg();
  const d = plan.days.find((x) => x.date === day) ?? plan.days[0];

  // ---- datos del día: reparto por asignatura, temario y próximo examen ----
  const bySubj = new Map<number, { name: string; color: string; minutes: number }>();
  for (const b of d.blocks) { const s = bySubj.get(b.subjectId) ?? { name: b.subject, color: b.color, minutes: 0 }; s.minutes += b.minutes; bySubj.set(b.subjectId, s); }
  const ids = [...bySubj.keys()];
  const topics = ids.length ? all<any>(`SELECT subject_id, status FROM topics WHERE subject_id IN (${ids.join(",")})`) : [];
  const prepOf = (id: number) => { const ts = topics.filter((t) => t.subject_id === id); return ts.length ? Math.round(ts.reduce((a, t) => a + (TOPIC_STATUS[t.status]?.w ?? 0), 0) / ts.length * 100) : null; };
  const nextExams = all<any>("SELECT subject_id, MIN(date) date FROM exams WHERE deleted=0 AND date>=? GROUP BY subject_id", day);
  const nextExam = (id: number) => nextExams.find((e) => e.subject_id === id)?.date as string | undefined;
  const dayExams = all<any>("SELECT e.*, s.name sname, s.color FROM exams e JOIN subjects s ON s.id=e.subject_id WHERE e.deleted=0 AND e.date=?", day);

  // ---- rango horario: el día real (gym, clases, estudio), redondeado a horas ----
  const starts = [...d.fixed.map((f) => f.s), ...d.blocks.map((b) => toMin(b.start))], ends = [...d.fixed.map((f) => f.e), ...d.blocks.map((b) => toMin(b.end))];
  const weekend = [0, 6].includes(parseYmd(day).getDay());
  const h0 = Math.floor(Math.min(toMin(weekend ? cfg.weekendStart : cfg.windowStart), ...starts) / 60), h1 = Math.ceil(Math.min(24 * 60, Math.max(toMin(weekend ? cfg.weekendEnd : cfg.windowEnd), ...ends)) / 60);
  const hours = Array.from({ length: h1 - h0 }, (_, i) => h0 + i);
  const top = (m: number) => ((m - h0 * 60) / 60) * PX;
  const items = [...d.fixed.map((f) => ({ s: f.s, kind: "fixed" as const, f })), ...d.blocks.map((b) => ({ s: toMin(b.start), kind: "block" as const, b }))].sort((a, b) => a.s - b.s);
  const clashes = d.blocks.filter((b) => d.fixed.some((f) => f.kind === "class" && f.s < toMin(b.end) && f.e > toMin(b.start)));

  return (
    <>
      <PageHead title="🗓️ Plan de estudio" sub={`${fmtLong(day).charAt(0).toUpperCase()}${fmtLong(day).slice(1)}${day === t0 ? " · hoy" : ""}`}>
        <div className="row"><Link className="btn ghost sm" href={`?day=${addDays(day, -1)}`}>← Día anterior</Link><Link className="btn ghost sm" href={`?day=${t0}`}>Hoy</Link><Link className="btn ghost sm" href={`?day=${addDays(day, 1)}`}>Día siguiente →</Link></div>
      </PageHead>

      {/* ---------- Resumen del día + minicalendario del mes ---------- */}
      <div className="sp-top wide">
      <div className="card">
        <div className="row between" style={{ gap: 10, flexWrap: "wrap" }}>
          <div><div className="muted small">Estudio planificado</div><div className="stat">{d.studyMinutes ? dur(d.studyMinutes) : "—"}</div></div>
          {dayExams.map((e) => <span key={e.id} className="pill red">🧠 {e.kind ?? "Examen"} · {e.sname}{e.time ? ` · ${e.time}` : ""}</span>)}
        </div>
        {[...bySubj.entries()].map(([id, s]) => {
          const prep = prepOf(id), ex = nextExam(id), dd = ex ? daysUntil(ex, day) : null;
          return (
            <div className="sp-subj" key={id}>
              <div className="row between" style={{ gap: 6 }}><b style={{ color: s.color }}>{s.name}</b><b className="small">{dur(s.minutes)}</b></div>
              <div className="sp-bar"><i style={{ width: `${(s.minutes / Math.max(d.studyMinutes, 1)) * 100}%`, background: s.color }} /></div>
              <div className="row small" style={{ gap: 6, marginTop: 3 }}>
                <span className="pill" title="Temario preparado">📖 {prep === null ? "sin temario" : `${prep}%`}</span>
                {dd !== null ? <span className={`pill ${urgency(dd)}`}>🧠 {relDays(dd)}</span> : <span className="pill">🧠 sin examen</span>}
              </div>
            </div>);
        })}
        {clashes.length > 0 && <p className="small" style={{ marginTop: 8 }}>⚠️ Ojo: {clashes.map((b) => `${b.subject} (${b.startAlt ? `${b.start} o ${b.startAlt}` : b.start}–${b.end})`).join(", ")} coincide con una clase de este día.</p>}
      </div>
      <MiniCal day={day} today={t0} />
      </div>

      <div className="grid g2">
        {/* ---------- Lista del día ---------- */}
        <div className="card" style={{ alignSelf: "start" }}>
          <h2>Qué estudiar</h2>
          {items.map((it, i) => it.kind === "fixed" ? (
            <div className="item muted" key={i} style={{ padding: "4px 0" }}><span>{ICON[it.f.kind]}</span><span className="small"><b>{hhmm(it.f.s)}–{hhmm(it.f.e)}</b> {it.f.label}</span></div>
          ) : (
            <div className="item" key={i} style={{ padding: "8px 0" }}><span className="dot" style={{ background: it.b.color, width: 12, height: 12, borderRadius: 4 }} />
              <div className="grow" style={{ opacity: it.b.mark === "missed" ? 0.6 : 1 }}><b>{it.b.startAlt ? `${it.b.start} o ${it.b.startAlt}` : it.b.start}–{it.b.end}</b> · <span style={{ color: it.b.color }}>{it.b.subject}</span>{it.b.mark === "done" && <span className="pill green" style={{ marginLeft: 6 }}>✓ Hecho</span>}{it.b.mark === "missed" && <span className="pill red" style={{ marginLeft: 6 }}>✗ No hecho</span>}<div style={{ textDecoration: it.b.mark === "missed" ? "line-through" : undefined }}>📖 {it.b.what}</div>{it.b.note && <div className="small" style={{ marginTop: 2 }}>↪︎ {it.b.note}</div>}<div className="muted small"><AutoLink text={it.b.why} />{it.b.where ? ` · ${it.b.where}` : ""}</div></div>
              <StudyMarkButtons key={`${blockKey(day, it.b.start, it.b.subjectId)}-${it.b.mark ?? ""}`} k={blockKey(day, it.b.start, it.b.subjectId)} mark={it.b.mark} what={it.b.what} /></div>
          ))}
          {!d.blocks.length && <Empty>{day < t0 ? "Día pasado." : "Sin estudio planificado (no hay huecos libres suficientes)."}</Empty>}
        </div>

        {/* ---------- Calendario del día ---------- */}
        <div className="card sp-calwrap">
          <div className="sp-cal" style={{ gridTemplateColumns: "52px minmax(0,1fr)", ["--h" as any]: `${hours.length * PX}px` }}>
            <div className="sp-axis"><div className="sp-head" />{hours.map((h) => <div key={h} className="sp-hour" style={{ height: PX }}>{String(h).padStart(2, "0")}:00</div>)}</div>
            <div className={`sp-day${day === t0 ? " today" : ""}`} style={{ opacity: 1 }}>
              <div className="sp-head"><b>{d.studyMinutes ? dur(d.studyMinutes) : "—"}</b></div>
              <div className="sp-body">
                {hours.map((h) => <div key={h} className="sp-line" style={{ top: top(h * 60) }} />)}
                {d.fixed.map((f, i) => (
                  <div key={`f${i}`} className={`sp-ev fx ${f.kind}`} style={{ top: top(f.s), height: Math.max(14, top(f.e) - top(f.s)) }} title={`${hhmm(f.s)}–${hhmm(f.e)} ${f.label}`}><span>{ICON[f.kind]} {f.label}</span></div>))}
                {d.blocks.map((b, i) => (
                  <div key={`b${i}`} className="sp-ev st" style={{ top: top(toMin(b.start)), height: Math.max(18, top(toMin(b.end)) - top(toMin(b.start))), background: b.color }} title={`${b.start}–${b.end} · ${b.subject} · ${b.what}`}>
                    <b>{b.mark === "done" ? "✅ " : b.mark === "missed" ? "❌ " : ""}{b.startAlt ? `${b.start} o ${b.startAlt}` : b.start} {b.subject}</b><span>{b.what}</span></div>))}
                {day === t0 && <NowLine top={top} />}
              </div>
            </div>
          </div>
        </div>
      </div>
      <p className="muted small" style={{ marginTop: 14 }}>Marca cada bloque: ✓ hecho (todo sigue igual) o ✗ no hecho (su contenido pasa al siguiente bloque de esa asignatura y el resto del plan se corre; pulsa otra vez para deshacer). Los días sin plan fijado se reparten solos según tus clases, exámenes, tareas y temas. Ajusta gimnasio, comidas y límites en <Link href="/settings" style={{ color: "var(--accent)" }}>Configuración</Link>.</p>
    </>
  );
}

/** Línea de «ahora» en el día de hoy */
function NowLine({ top }: { top: (m: number) => number }) {
  const n = new Date(), m = n.getHours() * 60 + n.getMinutes();
  return <div className="sp-now" style={{ top: top(m) }} />;
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** Minicalendario del mes del día elegido: pulsa un día para ir a él (los días con examen llevan un punto). */
function MiniCal({ day, today: t0 }: { day: string; today: string }) {
  const y = +day.slice(0, 4), m = +day.slice(5, 7), first = `${day.slice(0, 7)}-01`;
  const lead = (parseYmd(first).getDay() + 6) % 7, len = new Date(y, m, 0).getDate();
  const exams = new Set(all<any>("SELECT DISTINCT date FROM exams WHERE deleted=0 AND substr(date,1,7)=?", day.slice(0, 7)).map((e) => e.date as string));
  const ymd = (d: number) => `${day.slice(0, 7)}-${String(d).padStart(2, "0")}`;
  return (
    <div className="card mcal">
      <div className="row between" style={{ marginBottom: 6 }}>
        <Link className="btn ghost sm" href={`?day=${addDays(first, -1).slice(0, 7)}-01`} aria-label="Mes anterior">‹</Link>
        <b style={{ textTransform: "capitalize" }}>{MESES[m - 1]} {y}</b>
        <Link className="btn ghost sm" href={`?day=${addDays(first, 31).slice(0, 7)}-01`} aria-label="Mes siguiente">›</Link>
      </div>
      <div className="mcal-g">
        {["L", "M", "X", "J", "V", "S", "D"].map((w) => <span key={w} className="mcal-w">{w}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`e${i}`} />)}
        {Array.from({ length: len }, (_, i) => { const d = ymd(i + 1);
          return <Link key={d} href={`?day=${d}`} className={`mcal-d${d === day ? " on" : ""}${d === t0 ? " today" : ""}`} title={exams.has(d) ? "Día con examen" : undefined}>{i + 1}{exams.has(d) && <i />}</Link>; })}
      </div>
    </div>
  );
}
