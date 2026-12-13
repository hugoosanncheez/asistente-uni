import Link from "next/link";
import { all } from "@/lib/db";
import { PageHead, TopicStatus, TopicMenu, Empty } from "@/components/ui";
import { TOPIC_STATUS, subTopic } from "@/lib/planner";
import { TERMS } from "@/lib/dates";
import { addTopic } from "../../actions";

export default function Syllabus() {
  const subjects = all<any>("SELECT * FROM subjects WHERE hidden=0 ORDER BY name");
  return (
    <>
      <PageHead title="📖 Temario" sub="Cambia el estado de cada tema a mano" />
      {[1, 2, 0].map((t) => { const group = subjects.filter((s) => (s.term ?? 0) === t); if (!group.length) return null; return (
      <section key={t} style={{ marginBottom: 22 }}>
      <h2>{t ? `📘 ${TERMS[t]}` : "Sin cuatrimestre asignado"}</h2>
      <div className="grid g2">
        {group.map((s) => {
          const topics = all<any>("SELECT * FROM topics WHERE subject_id=? ORDER BY number", s.id);
          const notes = all<any>("SELECT id,title,url FROM documents WHERE subject_id=? AND kind LIKE 'Resumen propio%' ORDER BY created_at DESC", s.id);
          const pct = topics.length ? Math.round((topics.reduce((a, t) => a + TOPIC_STATUS[t.status].w, 0) / topics.length) * 100) : 0;
          return (
            <div className="card" key={s.id} style={{ borderTop: `4px solid ${s.color}` }}>
              <div className="row between"><h2 style={{ margin: 0, color: s.color }}>{s.name.toUpperCase()}</h2><b>{pct}%</b></div>
              <div className="bar" style={{ margin: "6px 0 10px" }}><i style={{ width: pct + "%" }} /></div>
              {notes.length > 0 && <div className="small" style={{ marginBottom: 8 }}>{notes.map((d) => <div key={d.id}>{d.url ? <a href={d.url} target="_blank" rel="noreferrer">{d.title} ↗</a> : <Link href={`/subjects/${s.id}?tab=materiales`}>{d.title}</Link>}</div>)}</div>}
              {topics.length ? topics.map((t, i) => { const st = subTopic(t.title), prev = i ? subTopic(topics[i - 1].title) : null; return (
                <div key={t.id}>{st && st.tema !== prev?.tema && <div style={{ fontWeight: 600, marginTop: i ? 10 : 0 }}>Tema {st.tema}{t.tema_title ? ` · ${t.tema_title}` : ""} {t.url && <a href={t.url} target="_blank" rel="noreferrer" title="Abrir el panel de estudio" style={{ color: "var(--accent)" }}>↗</a>}</div>}
                <div className="item" style={{ padding: "6px 0", alignItems: "center", paddingLeft: st ? 14 : 0 }}>
                  <div className="grow">{st ? <><b>{st.code}</b> <span className="muted">{st.rest}</span> {t.url && <a href={t.url} target="_blank" rel="noreferrer" title="Abrir el panel de estudio" style={{ color: "var(--accent)" }}>↗</a>}</> : <><b>Tema {t.number}</b> <span className="muted">{t.title.replace(/^Tema \d+$/, "")}</span> {t.url && <a href={t.url} target="_blank" rel="noreferrer" title="Abrir el panel de estudio" style={{ color: "var(--accent)" }}>↗</a>}</>}</div><TopicStatus id={t.id} status={t.status} back="/syllabus" /><TopicMenu id={t.id} title={t.title} back="/syllabus" />
                </div></div>); }) : <Empty>Sin temas todavía.</Empty>}
              <form action={addTopic} className="row" style={{ marginTop: 8 }}><input type="hidden" name="subject_id" value={s.id} /><input name="title" placeholder="Nuevo tema…" /><button className="btn ghost sm">Añadir</button></form>
            </div>);
        })}
      </div>
      </section>); })}
      {!subjects.length && <Empty>Primero crea o importa asignaturas.</Empty>}
    </>
  );
}
