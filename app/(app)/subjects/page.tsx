import Link from "next/link";
import { all } from "@/lib/db";
import { PageHead, Empty } from "@/components/ui";
import { TERMS, today, daysUntil, relDays, urgency, fmtDate } from "@/lib/dates";
import { TOPIC_STATUS } from "@/lib/planner";
import { addSubject } from "../../actions";

export default function Subjects() {
  const t0 = today();
  const subs = all<any>(`SELECT s.*, (SELECT COUNT(*) FROM tasks t WHERE t.subject_id=s.id AND t.deleted=0 AND t.status!='done') tasks,
    (SELECT COUNT(*) FROM announcements a WHERE a.subject_id=s.id AND a.read=0) ann,
    (SELECT COUNT(*) FROM documents d WHERE d.subject_id=s.id) docs FROM subjects s WHERE s.hidden=0 ORDER BY s.name`);
  const nextExam = new Map(all<any>(`SELECT subject_id, kind, title, date FROM exams WHERE deleted=0 AND date>=? ORDER BY date`, t0).reverse().map((e) => [e.subject_id, e]));
  const topics = all<{ subject_id: number; status: string }>("SELECT subject_id, status FROM topics");
  const prepOf = (id: number) => { const ts = topics.filter((t) => t.subject_id === id); return ts.length ? Math.round(ts.reduce((a, t) => a + (TOPIC_STATUS[t.status]?.w ?? 0), 0) / ts.length * 100) : null; };
  return (
    <>
      <PageHead title="📚 Asignaturas" />
      {[1, 2, 0].map((t) => {
        const list = subs.filter((s) => (s.term ?? 0) === t);
        if (!list.length) return null;
        return (
          <section key={t} style={{ marginBottom: 22 }}>
            <h2>{t ? `📘 ${TERMS[t]}` : "Sin cuatrimestre asignado"} <span className="muted small">· {list.length} asignaturas</span></h2>
            <div className="grid g3">
              {list.map((s) => {
                const e = nextExam.get(s.id), d = e ? daysUntil(e.date, t0) : null, prep = prepOf(s.id);
                return (
                  <Link href={`/subjects/${s.id}`} className="card subj-card" key={s.id} style={{ borderTop: `4px solid ${s.color}` }}>
                    <div><h3 style={{ color: s.color }}>{s.name}</h3><div className="muted small">{s.teacher ?? "Profesor sin indicar"}{s.grp ? ` · Grupo ${s.grp}` : ""}</div></div>
                    <div className="next">{e ? <div className="row between" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}><div><b>🧠 {e.kind ?? "Examen"}</b><div className="muted small">{fmtDate(e.date)}</div></div><span className={`pill ${urgency(d!)}`}>{relDays(d!)}</span></div> : <span className="muted">Sin exámenes próximos</span>}</div>
                    {prep !== null && <div><div className="row between small muted"><span>Temario</span><span>{prep}%</span></div><div className="bar"><i style={{ width: `${prep}%` }} /></div></div>}
                    <div className="row small muted" style={{ gap: 14 }}><span>📝 {s.tasks} pendientes</span><span style={s.ann ? { color: "var(--red)", fontWeight: 600 } : undefined}>📢 {s.ann} sin leer</span><span>📄 {s.docs}</span></div>
                  </Link>);
              })}
            </div>
          </section>
        );
      })}
      {!subs.length && <Empty>Aún no hay asignaturas.</Empty>}
      <details className="card" style={{ marginTop: 18 }}><summary style={{ fontSize: "1rem", color: "var(--text)", fontWeight: 600 }}>➕ Añadir asignatura</summary>
        <form action={addSubject} className="form inline" style={{ marginTop: 10 }}><label className="l">Nombre<input name="name" required /></label><label className="l">Código<input name="code" /></label><label className="l">Profesor<input name="teacher" /></label><label className="l">Cuatrimestre<select name="term"><option value="">—</option><option value="1">1.º</option><option value="2">2.º</option></select></label><button className="btn">Crear</button></form></details>
    </>
  );
}
