import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { today, fmtWhen, fmtDate, daysUntil, relDays, urgency, DAYS, timeOf } from "@/lib/dates";
import { examTopics, TOPIC_STATUS, subTopic } from "@/lib/planner";
import { ensureGradeRows, summarize, fmt, type GradeRow } from "@/lib/grades";
import { TopicStatus, TopicMenu, TaskStatus, CAT, ConfPill, Empty } from "@/components/ui";
import { updateSubject, deleteSubject, addPractice } from "../../../actions";
import { classColor } from "@/lib/calendar";
import { AnnTheme } from "@/components/annView";
import { groupSubjectAnnouncements } from "@/lib/annGroups";

const TABS = [["resumen", "Resumen"], ["temario", "Temario"], ["practicas", "Prácticas"], ["examenes", "Exámenes"], ["tareas", "Tareas"], ["anuncios", "Anuncios"], ["materiales", "Materiales"], ["ajustes", "Ajustes"]] as const;
type Tab = (typeof TABS)[number][0];

/** Documentos oficiales (guía, programa, temario, manual…) frente a material docente subido por el profesor */
const isMaterial = (kind: string | null) => !!kind && kind.startsWith("Material docente");
const fileIcon = (title: string) => /\.pdf$/i.test(title) ? "📕" : /\.(csv|xlsx?)$/i.test(title) ? "📗" : /\.(pptx?|key)$/i.test(title) ? "📙" : /\.(docx?|odt)$/i.test(title) ? "📘" : "📄";
const published = (kind: string | null) => kind?.match(/publicado (?:el )?(\d{2}\/\d{2}\/\d{4})/)?.[1] ?? null;

export default async function SubjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; q?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = get<any>("SELECT * FROM subjects WHERE id=?", +id);
  if (!s) notFound();
  const tabs = TABS.filter(([k]) => k !== "practicas" || s.has_practices);
  const tab: Tab = (tabs.find(([k]) => k === sp.tab)?.[0] ?? "resumen") as Tab;
  const t0 = today(), base = `/subjects/${s.id}`, here = `${base}?tab=${tab}`, color = s.color ?? "var(--accent)";

  const tasks = all<any>("SELECT * FROM tasks WHERE subject_id=? AND deleted=0 ORDER BY status='done', due", s.id);
  const exams = all<any>("SELECT * FROM exams WHERE subject_id=? AND deleted=0 AND (date IS NULL OR date>=?) ORDER BY date", s.id, t0);
  const topics = all<any>("SELECT * FROM topics WHERE subject_id=? ORDER BY number", s.id);
  const practices = s.has_practices ? all<any>("SELECT * FROM practices WHERE subject_id=? ORDER BY number", s.id) : [];
  const practDone = practices.filter((p) => p.status === "done").length;
  const anns = all<any>("SELECT * FROM announcements WHERE subject_id=? ORDER BY published_at DESC", s.id);
  const docs = all<any>("SELECT * FROM documents WHERE subject_id=? ORDER BY created_at DESC", s.id);
  const classes = all<any>("SELECT * FROM events WHERE subject_id=? AND kind='class' AND deleted=0 AND substr(start,1,10)>=? ORDER BY start LIMIT 40", s.id, t0);
  ensureGradeRows();
  const grade = summarize(s.code, all<GradeRow>("SELECT * FROM grades WHERE subject_id=? ORDER BY id", s.id));

  const weekly = new Map<string, any>();
  for (const c of classes) { const k = `${new Date(c.start).getDay()}-${timeOf(c.start)}`; if (!weekly.has(k)) weekly.set(k, c); }
  const upcoming = exams.filter((e) => e.date && e.date >= t0);
  const next = upcoming[0], nextDays = next ? daysUntil(next.date, t0) : null;
  const pending = tasks.filter((t) => t.status !== "done");
  const prep = topics.length ? Math.round((topics.reduce((a, t) => a + (TOPIC_STATUS[t.status]?.w ?? 0), 0) / topics.length) * 100) : null;
  const unread = anns.filter((a) => !a.read).length;
  const count: Partial<Record<Tab, number>> = { temario: topics.length, practicas: practices.length, examenes: upcoming.length, tareas: pending.length, anuncios: unread, materiales: docs.length };

  const q = (sp.q ?? "").trim().toLowerCase();
  const shownDocs = q ? docs.filter((d) => (d.title + " " + (d.kind ?? "")).toLowerCase().includes(q)) : docs;
  const official = shownDocs.filter((d) => !isMaterial(d.kind)), material = shownDocs.filter((d) => isMaterial(d.kind));

  const ExamRow = ({ e }: { e: any }) => {
    const { prep: p } = examTopics(e.id, s.id); const d = e.date ? daysUntil(e.date, t0) : null;
    return (
      <div className="item" style={{ alignItems: "center" }}>
        <div className="grow"><b>{e.kind ?? e.title}</b><div className="muted small">{fmtWhen(e.time ? `${e.date}T${e.time}` : e.date)}{e.place ? ` · ${e.place}` : ""}</div>
          <div className="row" style={{ gap: 6, marginTop: 4 }}><ConfPill c={e.confidence} />{p !== null && <span className="pill">{p}% preparado</span>}</div></div>
        {d !== null && <span className={`pill ${d < 0 ? "" : urgency(d)}`}>{relDays(d)}</span>}
      </div>);
  };
  const TaskRow = ({ t }: { t: any }) => (
    <div className="item" style={{ alignItems: "center" }}><div className="grow"><b style={t.status === "done" ? { textDecoration: "line-through", opacity: .6 } : undefined}>{t.title}</b><div className="muted small">{fmtWhen(t.due)}</div></div><TaskStatus id={t.id} status={t.status} back={here} /></div>);
  const AnnRow = ({ a, full }: { a: any; full?: boolean }) => (
    <div className="item"><span>{CAT[a.category]?.ic ?? "⚪"}</span><div className="grow"><b style={{ fontWeight: a.read ? 500 : 700 }}>{a.title}</b>
      <div className="muted small">{a.published_at ? fmtDate(a.published_at) + " · " : ""}{a.summary}</div>
      {full && a.body && <details><summary>Ver anuncio completo</summary><div className="small" style={{ whiteSpace: "pre-wrap", marginTop: 6 }}>{a.body}</div></details>}</div></div>);
  const DocRow = ({ d }: { d: any }) => (
    <div className="item" style={{ padding: "8px 0" }}><span>{fileIcon(d.title)}</span><div className="grow" style={{ minWidth: 0 }}>
      <b style={{ overflowWrap: "anywhere", fontWeight: 600 }}>{d.url ? <a href={d.url} target="_blank" rel="noreferrer">{d.title} ↗</a> : d.title}</b>
      <div className="muted small">{isMaterial(d.kind) ? (published(d.kind) ? `Publicado ${published(d.kind)}` : "Material docente") : d.kind}</div></div></div>);

  return (
    <>
      <div className="muted small" style={{ marginBottom: 8 }}><Link href="/subjects">← Asignaturas</Link></div>

      <div className="card subj-hero" style={{ borderLeft: `6px solid ${color}` }}>
        <div className="row between" style={{ alignItems: "flex-start" }}>
          <div className="grow">
            <h1 style={{ margin: 0, color }}>{s.name}</h1>
            <div className="muted">{[s.teacher ?? "Profesor sin indicar", s.grp && `Grupo ${s.grp}`, s.credits && `${s.credits} ECTS`, s.term && `${s.term}${s.term === 1 ? ".er" : ".º"} cuatrimestre`, s.code && `Código ${s.code}`].filter(Boolean).join(" · ")}</div>
          </div>
        </div>
        {weekly.size > 0 && <div className="row" style={{ gap: 6, marginTop: 10 }}>{[...weekly.values()].map((c) => (
          <span className="pill" key={c.id}><span className="dot" style={{ margin: 0, width: 8, height: 8, background: classColor(c.variant) }} />{DAYS[new Date(c.start).getDay()]} {timeOf(c.start)}{c.end ? `–${timeOf(c.end)}` : ""}{c.place ? ` · ${c.place.replace(/\s*\(.*\)$/, "")}` : ""}</span>))}</div>}
        <div className="grid g4" style={{ marginTop: 14 }}>
          <Link href={`${base}?tab=examenes`} className="kpi"><div className="muted small">Próximo examen</div>
            {next ? <><b>{next.kind ?? "Examen"}</b><div><span className={`pill ${urgency(nextDays!)}`}>{relDays(nextDays!)}</span> <span className="small muted">{fmtDate(next.date)}</span></div></> : <b>Ninguno</b>}</Link>
          <Link href={`${base}?tab=temario`} className="kpi"><div className="muted small">Temario preparado</div><b>{prep === null ? "—" : `${prep}%`}</b>{prep !== null && <div className="bar"><i style={{ width: `${prep}%` }} /></div>}</Link>
          <Link href={`${base}?tab=tareas`} className="kpi"><div className="muted small">Tareas pendientes</div><b>{pending.length}</b><div className="small muted">{tasks.length - pending.length} hechas</div></Link>
          <Link href="/grades" className="kpi"><div className="muted small">Nota actual</div><b>{grade.current === null ? "—" : fmt(grade.current)}</b><div className="small muted">{grade.graded}/{grade.total} pruebas con nota</div></Link>
        </div>
      </div>

      <nav className="tabs" style={{ margin: "16px 0" }}>
        {tabs.map(([k, label]) => <Link key={k} href={`${base}?tab=${k}`} className={tab === k ? "on" : ""}>{label}{count[k] ? ` · ${count[k]}` : ""}</Link>)}
      </nav>

      {tab === "resumen" && (
        <div className="grid g2">
          <div className="card"><h2>🧠 Próximos exámenes</h2>{upcoming.length ? upcoming.slice(0, 3).map((e) => <ExamRow key={e.id} e={e} />) : <Empty>Sin exámenes próximos.</Empty>}</div>
          <div className="card"><h2>📝 Tareas pendientes</h2>{pending.length ? pending.slice(0, 5).map((t) => <TaskRow key={t.id} t={t} />) : <Empty>Nada pendiente 🎉</Empty>}</div>
          <div className="card"><div className="row between"><h2>📢 Últimos anuncios</h2>{anns.length > 3 && <Link className="small" href={`${base}?tab=anuncios`}>Ver todos →</Link>}</div>{anns.length ? anns.slice(0, 3).map((a) => <AnnRow key={a.id} a={a} />) : <Empty>Sin anuncios.</Empty>}</div>
          <div className="card"><div className="row between"><h2>📄 Material reciente</h2>{docs.length > 4 && <Link className="small" href={`${base}?tab=materiales`}>Ver los {docs.length} →</Link>}</div>{docs.length ? docs.slice(0, 4).map((d) => <DocRow key={d.id} d={d} />) : <Empty>Sin documentos.</Empty>}</div>
          {s.info && <div className="card"><h2>🗒️ Notas</h2><div style={{ whiteSpace: "pre-wrap" }}>{s.info}</div></div>}
        </div>
      )}

      {tab === "temario" && (
        <div className="card">
          <div className="row between"><h2>📖 Temario</h2>{prep !== null && <span className="small muted">{prep}% preparado</span>}</div>
          {prep !== null && <div className="bar" style={{ marginBottom: 8 }}><i style={{ width: `${prep}%` }} /></div>}
          {docs.some((d) => String(d.kind ?? "").startsWith("Resumen propio")) && <div style={{ marginBottom: 10 }}><div className="muted small">📘 Mis apuntes y resúmenes</div>{docs.filter((d) => String(d.kind ?? "").startsWith("Resumen propio")).map((d) => <DocRow key={d.id} d={d} />)}</div>}
          {topics.length ? topics.map((t, i) => { const st = subTopic(t.title), prev = i ? subTopic(topics[i - 1].title) : null; return (
            <div key={t.id}>{st && st.tema !== prev?.tema && <h3 style={{ margin: i ? "12px 0 4px" : "0 0 4px" }}>Tema {st.tema}{t.tema_title ? ` · ${t.tema_title}` : ""} {t.url && <a href={t.url} target="_blank" rel="noreferrer" title="Abrir el panel de estudio" style={{ color: "var(--accent)" }}>↗</a>}</h3>}
            <div className="item" style={{ alignItems: "center" }}>
              <span className="pill" style={{ minWidth: 64, justifyContent: "center" }}>{st ? st.code : `Tema ${t.number}`}</span>
              <div className="grow">{(st ? st.rest : t.title.replace(/^Tema \d+\.?\s*/, "")) || <span className="muted">Sin título</span>} {t.url && <a href={t.url} target="_blank" rel="noreferrer" title="Abrir el panel de estudio" style={{ color: "var(--accent)" }}>↗</a>}</div>
              <TopicStatus id={t.id} status={t.status} back={here} /><TopicMenu id={t.id} title={t.title} back={here} />
            </div></div>); }) : <Empty>Sin temas.</Empty>}
        </div>
      )}

      {tab === "practicas" && (
        <div className="card">
          <div className="row between"><h2>🧪 Prácticas</h2>{practices.length > 0 && <span className="small muted">{practDone}/{practices.length} hechas</span>}</div>
          {practices.length > 0 && <div className="bar" style={{ marginBottom: 8 }}><i style={{ width: `${Math.round(practDone / practices.length * 100)}%` }} /></div>}
          {practices.length ? practices.map((p) => (
            <div className="item" key={p.id} style={{ alignItems: "center" }}>
              <span className="pill" style={{ minWidth: 84, justifyContent: "center" }}>Práctica {p.number}</span>
              <div className="grow">{p.title.replace(/^Práctica \d+\.?\s*/, "") || <span className="muted">Sin título</span>}</div>
              <TopicStatus id={p.id} status={p.status} back={here} practice /><TopicMenu id={p.id} title={p.title} back={here} practice />
            </div>)) : <Empty>Sin prácticas todavía.</Empty>}
          <form action={addPractice} className="row" style={{ marginTop: 10, gap: 6 }}>
            <input type="hidden" name="subject_id" value={s.id} /><input type="hidden" name="back" value={here} />
            <input name="number" inputMode="numeric" placeholder="Nº" style={{ width: 60 }} />
            <input name="title" placeholder="Nueva práctica…" style={{ flex: 1 }} />
            <button className="btn ghost sm">Añadir</button>
          </form>
        </div>
      )}

      {tab === "examenes" && (
        <div className="card"><h2>🧠 Exámenes</h2>{exams.length ? exams.map((e) => <ExamRow key={e.id} e={e} />) : <Empty>Sin exámenes.</Empty>}
          <div className="small muted" style={{ marginTop: 8 }}>Para editar fechas o temas ve a <Link href="/exams">Exámenes</Link>.</div></div>
      )}

      {tab === "tareas" && (
        <div className="grid g2">
          <div className="card"><h2>📝 Pendientes</h2>{pending.length ? pending.map((t) => <TaskRow key={t.id} t={t} />) : <Empty>Nada pendiente 🎉</Empty>}</div>
          <div className="card"><h2>✅ Hechas</h2>{tasks.length > pending.length ? tasks.filter((t) => t.status === "done").map((t) => <TaskRow key={t.id} t={t} />) : <Empty>Todavía ninguna.</Empty>}</div>
        </div>
      )}

      {tab === "anuncios" && (
        <div className="card"><h2>📢 Anuncios</h2>{anns.length ? groupSubjectAnnouncements(anns).map((t) => <AnnTheme key={t.key} t={t} back={here} open />) : <Empty>Sin anuncios.</Empty>}</div>
      )}

      {tab === "materiales" && (
        <>
          <form className="row" style={{ marginBottom: 12 }}><input type="hidden" name="tab" value="materiales" />
            <input name="q" defaultValue={sp.q ?? ""} placeholder="🔎 Buscar en los materiales…" style={{ flex: 1 }} />
            {q && <Link className="btn ghost sm" href={`${base}?tab=materiales`}>Quitar filtro</Link>}</form>
          <div className="grid g2" style={{ alignItems: "start" }}>
            <div className="card"><h2>📌 Guías, programa y temario</h2>{official.length ? official.map((d) => <DocRow key={d.id} d={d} />) : <Empty>Nada por aquí.</Empty>}</div>
            <div className="card"><h2>📂 Material docente <span className="muted small">· {material.length}</span></h2>{material.length ? material.map((d) => <DocRow key={d.id} d={d} />) : <Empty>Nada por aquí.</Empty>}</div>
          </div>
        </>
      )}

      {tab === "ajustes" && (
        <div className="card" style={{ maxWidth: 560 }}><h2>⚙️ Datos de la asignatura</h2>
          <form action={updateSubject} className="form"><input type="hidden" name="id" value={s.id} /><input type="hidden" name="back" value={here} />
            <label className="l">Profesor<input name="teacher" defaultValue={s.teacher ?? ""} /></label>
            <div className="grid g3" style={{ gap: 8 }}>
              <label className="l">Cuatrimestre<select name="term" defaultValue={s.term ?? ""}><option value="">—</option><option value="1">1.er cuatrimestre</option><option value="2">2.º cuatrimestre</option></select></label>
              <label className="l">Créditos ECTS<input name="credits" inputMode="decimal" defaultValue={s.credits ?? ""} /></label>
              <label className="l">Mi grupo<input name="grp" defaultValue={s.grp ?? ""} /></label>
            </div>
            <label className="row" style={{ gap: 6 }}><input type="checkbox" name="has_practices" defaultChecked={!!s.has_practices} style={{ width: "auto" }} />Tiene prácticas (muestra la pestaña «Prácticas»)</label>
            <label className="l">Notas<textarea name="info" defaultValue={s.info ?? ""} style={{ minHeight: 80 }} /></label>
            <div className="row"><button className="btn sm">Guardar</button></div></form>
          <details style={{ marginTop: 18 }}><summary>Zona peligrosa</summary>
            <form action={deleteSubject} style={{ marginTop: 8 }}><input type="hidden" name="id" value={s.id} /><button className="btn danger sm">Eliminar asignatura y sus exámenes/temas</button></form></details>
        </div>
      )}
    </>
  );
}
