import { all } from "@/lib/db";
import { today, daysUntil, fmtLong, relDays, urgency, TERMS } from "@/lib/dates";
import { examTopics, subTopic, TOPIC_STATUS } from "@/lib/planner";
import { PageHead, ConfPill, Empty } from "@/components/ui";
import { addExam, editExam, resolveDate, resolveTopic, deleteExam } from "../../actions";

const SRC: Record<string, string> = { announcement: "Anuncio", document: "Documento", manual: "Manual", ics: "Calendario (iCal)", moodle: "Moodle" };

export default function Exams() {
  const t0 = today();
  const subjects = all<any>("SELECT id,name FROM subjects WHERE hidden=0 ORDER BY name");
  const exams = all<any>("SELECT e.*, s.name sname, s.color, s.term FROM exams e JOIN subjects s ON s.id=e.subject_id WHERE e.deleted=0 AND (e.date IS NULL OR e.date>=date('now','localtime')) ORDER BY (e.date IS NULL), e.date");
  return (
    <>
      <PageHead title="🧠 Exámenes" sub="Fecha, temario y preparación. Todo dato detectado enlaza con su fuente." />
      {[1, 2, 0].map((t) => { const group = exams.filter((e) => (e.term ?? 0) === t); if (!group.length) return null; return (
      <section key={t} style={{ marginBottom: 22 }}>
      <h2>{t ? `📘 ${TERMS[t]}` : "Sin cuatrimestre asignado"}</h2>
      <div className="grid g2">
        {group.map((e) => {
          const { topics, conflicts, prep } = examTopics(e.id, e.subject_id);
          const claims = all<any>("SELECT * FROM claims WHERE exam_id=? ORDER BY created_at", e.id);
          const dates = [...new Set(claims.filter((c) => c.kind === "date").map((c) => c.value))];
          const d = e.date ? daysUntil(e.date, t0) : null;
          const docs = all<any>("SELECT id,title,url FROM documents WHERE subject_id=? ORDER BY (url LIKE 'http%') DESC, id DESC LIMIT 5", e.subject_id);
          return (
            <div className="card" key={e.id} style={{ borderTop: `4px solid ${e.color}` }}>
              <div className="row between"><h2 style={{ margin: 0, color: e.color }}>{e.sname.toUpperCase()}</h2><ConfPill c={e.confidence} /></div>
              <div className="muted">{e.kind}</div>
              <div style={{ margin: "8px 0" }}>
                <b>{e.date ? fmtLong(e.date) : "Fecha sin determinar"}</b>{e.time && ` · ${e.time}`}{e.place && ` · ${e.place}`}
                {d !== null && <> <span className={`pill ${d < 0 ? "" : urgency(d)}`}>{d < 0 ? "Pasado" : `Días restantes: ${d} (${relDays(d)})`}</span></>}
              </div>
              {e.conflict ? (
                <div className="warn" style={{ margin: "8px 0" }}>
                  <b>⚠️ POSIBLE CONTRADICCIÓN</b>
                  {dates.length > 1 && <div className="small">Fechas distintas según las fuentes. Elige la correcta:
                    <div className="row" style={{ marginTop: 4 }}>{dates.map((v) => (
                      <form action={resolveDate} key={v}><input type="hidden" name="id" value={e.id} /><input type="hidden" name="value" value={v} /><button className="btn sm ghost">Es el {v}</button></form>))}</div></div>}
                  {conflicts.map((n) => (
                    <div className="small" key={n} style={{ marginTop: 6 }}>Tema {n}: unas fuentes dicen que entra y otras que no.
                      <div className="row" style={{ marginTop: 4 }}>
                        {(["in", "out"] as const).map((k) => <form action={resolveTopic} key={k}><input type="hidden" name="id" value={e.id} /><input type="hidden" name="number" value={n} /><input type="hidden" name="keep" value={k} /><button className="btn sm ghost">{k === "in" ? "Sí entra" : "No entra"}</button></form>)}
                      </div></div>))}
                </div>) : null}
              <h3 style={{ marginTop: 10 }}>Temario</h3>
              {topics.length ? <div>{topics.map((t, i) => { const st = subTopic(t.title), prev = i ? subTopic(topics[i - 1].title) : null; return (
                <div key={t.id}>{st && st.tema !== prev?.tema && <div className="small" style={{ fontWeight: 600, marginTop: i ? 6 : 0 }}>Tema {st.tema}{t.tema_title ? ` · ${t.tema_title}` : ""} {t.url && <a href={t.url} target="_blank" rel="noreferrer" title="Abrir el panel de estudio" style={{ color: "var(--accent)" }}>↗</a>}</div>}
                <div className="small" style={st ? { paddingLeft: 14 } : undefined}>{TOPIC_STATUS[t.status].dot} {st ? `${st.code} ${st.rest}` : <>Tema {t.number}{/^Tema \d+$/.test(t.title) ? "" : " · " + t.title}</>}{conflicts.includes(t.number) && " ⚠️"}</div></div>); })}</div> : <div className="muted small">Temario no confirmado todavía.</div>}
              {prep !== null && <><div className="row between small" style={{ marginTop: 8 }}><span>Preparación</span><b>{prep}%</b></div><div className="bar"><i style={{ width: prep + "%" }} /></div></>}
              {docs.length > 0 && <div className="small" style={{ marginTop: 8 }}>📄 {docs.map((x, i) => <span key={x.id}>{i > 0 && " · "}{x.url && /^(https?:|\/docs\/)/.test(x.url) ? <a href={x.url} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>{x.title} ↗</a> : x.title}</span>)}</div>}
              <details style={{ marginTop: 10 }}><summary>Fuentes ({claims.length})</summary>
                {claims.map((c) => <div className="quote" key={c.id}><b>{c.kind}: {c.value}</b> — {SRC[c.src_type] ?? c.src_type}: {c.src_title}{c.quote && <div>«{c.quote}»</div>}</div>)}
              </details>
              <details style={{ marginTop: 6 }}><summary>Editar</summary>
                <form action={editExam} className="form inline" style={{ marginTop: 6 }}>
                  <input type="hidden" name="id" value={e.id} />
                  <label className="l">Fecha<input type="date" name="date" defaultValue={e.date ?? ""} /></label>
                  <label className="l">Hora<input type="time" name="time" defaultValue={e.time ?? ""} /></label>
                  <label className="l">Lugar<input name="place" defaultValue={e.place ?? ""} /></label>
                  <button className="btn sm">Guardar</button>
                </form>
                <form action={deleteExam} style={{ marginTop: 6 }}><input type="hidden" name="id" value={e.id} /><button className="btn danger sm">Eliminar examen</button></form>
              </details>
            </div>
          );
        })}
      </div>
      </section>); })}
      {!exams.length && <Empty>No hay exámenes todavía. Importa un anuncio en Integraciones o añade uno aquí.</Empty>}
      <div className="card" style={{ marginTop: 18 }}>
        <h2>➕ Añadir examen</h2>
        <form action={addExam} className="form inline">
          <label className="l">Asignatura<select name="subject_id" required><option value="">…</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="l">Tipo<input name="kind" placeholder="Parcial, Final…" /></label>
          <label className="l">Fecha<input type="date" name="date" required /></label>
          <label className="l">Hora<input type="time" name="time" /></label>
          <label className="l">Lugar<input name="place" /></label>
          <label className="l">Temas (nº)<input name="topics" placeholder="1,2,3,4" /></label>
          <button className="btn">Añadir</button>
        </form>
      </div>
    </>
  );
}
