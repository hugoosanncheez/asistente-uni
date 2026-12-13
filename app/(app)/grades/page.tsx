import { all } from "@/lib/db";
import { ensureGradeRows, summarize, fmt, rulesOf, SCHEMES, type GradeRow } from "@/lib/grades";
import { TERMS, fmtDate } from "@/lib/dates";
// Escala del examen: lo que vale la prueba en puntos (peso/10); sin peso, sobre 10.
const scaleOf = (r: GradeRow) => (r.weight !== null && r.weight > 0 ? r.weight / 10 : 10);
const fmt2 = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
const pts = (r: GradeRow) => ((r.grade ?? 0) / r.max) * scaleOf(r);
import { PageHead } from "@/components/ui";
import { saveGrade, deleteGrade, saveFinalGrade } from "../../actions";

export default function Grades() {
  ensureGradeRows();
  const subjects = all<any>("SELECT * FROM subjects WHERE hidden=0 ORDER BY term, name");
  const rowsOf = (id: number) => all<GradeRow>("SELECT * FROM grades WHERE subject_id=? ORDER BY (kind='component') DESC, (weight IS NULL), date, id", id);
  const sums = subjects.map((s) => ({ s, rows: rowsOf(s.id) })).map((x) => ({ ...x, sum: summarize(x.s.code, x.rows) }));
  // Créditos: se obtienen al aprobar (nota final oficial ≥ 5, o nota calculada con todas las pruebas ya evaluadas)
  const passedOf = (x: (typeof sums)[number]) => (x.s.final_grade !== null && x.s.final_grade !== undefined ? x.s.final_grade >= 5 : x.sum.passed === true);
  const totalCredits = sums.reduce((a, x) => a + (x.s.credits ?? 0), 0), gotCredits = sums.filter(passedOf).reduce((a, x) => a + (x.s.credits ?? 0), 0);
  const withGrade = sums.filter((x) => x.sum.current !== null);
  const avg = withGrade.length ? withGrade.reduce((a, x) => a + (x.sum.current ?? 0), 0) / withGrade.length : null;
  return (
    <>
      <PageHead title="📊 Notas" sub="Tu nota de cada examen y de cada asignatura. Se rellena a mano; la media se calcula sola.">
        <div className="card" style={{ padding: "8px 14px", minWidth: 190 }}><div className="muted small">Créditos obtenidos</div><div className="stat" style={{ fontSize: "1.4rem" }}>{fmt(gotCredits)} <span className="muted small">/ {fmt(totalCredits)} ECTS</span></div>
          <div className="bar" style={{ marginTop: 4 }}><i style={{ width: `${totalCredits ? (gotCredits / totalCredits) * 100 : 0}%` }} /></div><div className="muted small">{fmt(totalCredits - gotCredits)} pendientes</div></div>
        <div className="card" style={{ padding: "8px 14px" }}><div className="muted small">Media provisional</div><div className="stat" style={{ fontSize: "1.4rem" }}>{fmt(avg)}</div><div className="muted small">{withGrade.length} asignatura(s) con nota</div></div>
      </PageHead>
      {[1, 2, 0].map((t) => {
        const group = sums.filter((x) => (x.s.term ?? 0) === t); if (!group.length) return null;
        return (
          <section key={t} style={{ marginBottom: 22 }}>
            <h2>{t ? `📘 ${TERMS[t]}` : "Sin cuatrimestre asignado"}</h2>
            <div className="grid g2">
              {group.map(({ s, rows, sum }) => (
                <div className="card" key={s.id} style={{ borderTop: `4px solid ${s.color}` }}>
                  <div className="row between"><h3 style={{ color: s.color, fontSize: "1.05rem" }}>{s.name} <span className="muted small">· {fmt(s.credits)} ECTS</span></h3>
                    <span className={`pill ${sum.passed === true ? "green" : sum.passed === false ? "red" : ""}`}>{sum.current === null ? "Sin nota" : `${fmt(sum.current)}${sum.passed === true ? " · Aprobada" : sum.passed === false ? " · Suspensa" : " · provisional"}`}</span></div>
                  <div className="muted small">{sum.note}</div>
                  <div className="row small" style={{ marginTop: 4 }}>{passedOf({ s, rows, sum }) ? <span className="pill green">🎓 {fmt(s.credits)} créditos obtenidos</span> : <span className="pill">{fmt(s.credits)} créditos pendientes</span>}
                    <form action={saveFinalGrade} className="row" style={{ gap: 4 }}><input type="hidden" name="id" value={s.id} /><input name="final" defaultValue={s.final_grade === null || s.final_grade === undefined ? "" : String(s.final_grade).replace(".", ",")} placeholder="Nota final (acta)" inputMode="decimal" style={{ width: 120 }} /><button className="btn ghost sm">Guardar</button></form></div>
                  {sum.need && <div className="warn small" style={{ margin: "6px 0" }}>🎯 {sum.need}</div>}
                  {sum.applied.map((a) => <div key={a} className="warn small" style={{ margin: "6px 0" }}>⚠️ {a}</div>)}
                  {rows.map((r) => (
                    <form action={saveGrade} key={r.id} className="item" style={{ alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <input type="hidden" name="id" value={r.id} />
                      <div className="grow" style={{ minWidth: 150 }}>{r.kind === "exam" ? "🧠" : "📝"} <b>{r.label}</b>{r.grade !== null && <> · <b>{fmt2((r.grade / r.max) * 10)}/10</b></>}
                        <div className="muted small">{r.date ? fmtDate(r.date, true) : "sin fecha"}{r.weight !== null ? ` · peso ${fmt(r.weight)} % (vale ${fmt2(r.weight / 10)} pts)` : ""}{r.weight !== null && r.grade !== null ? ` · aporta ${fmt2((r.grade / r.max) * r.weight / 10)} pts` : ""}{r.comment ? ` · ${r.comment}` : ""}</div></div>
                      <input type="hidden" name="scale" value={scaleOf(r)} />
                      <span className="row" style={{ gap: 4 }}><input name="grade" defaultValue={r.grade === null ? "" : String(Math.round(pts(r) * 1000) / 1000).replace(".", ",")} placeholder="Nota" inputMode="decimal" style={{ width: 76 }} aria-label={`Nota de ${r.label} sobre ${fmt(scaleOf(r))}`} /><span className="muted small">/ {fmt2(scaleOf(r))}</span></span>
                      <button className="btn sm">Guardar</button>
                      {r.kind !== "exam" && <button className="btn ghost sm" formAction={deleteGrade} title="Quitar esta prueba">🗑️</button>}
                    </form>
                  ))}
                  {s.code && SCHEMES[s.code] && <div className="muted small" style={{ marginTop: 8 }}>{rulesOf(s.code).map((t) => <div key={t}>📏 {t}</div>)}<a href={SCHEMES[s.code].guide} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>Guía docente oficial 2026-27 ↗</a></div>}
                  <details style={{ marginTop: 8 }}><summary>➕ Añadir prueba</summary>
                    <form action={saveGrade} className="form inline" style={{ marginTop: 6 }}>
                      <input type="hidden" name="subject_id" value={s.id} />
                      <label className="l">Nombre<input name="label" placeholder="Práctica 1, Examen…" required /></label>
                      <label className="l">Peso (%)<input name="weight" inputMode="decimal" /></label>
                      <label className="l">Nota (sobre 10)<input name="grade" inputMode="decimal" /></label>
                      <label className="l">Fecha<input type="date" name="date" /></label>
                      <button className="btn sm">Añadir</button>
                    </form></details>
                </div>))}
            </div>
          </section>);
      })}
    </>
  );
}
