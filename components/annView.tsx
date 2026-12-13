import { CAT, ReadToggle } from "@/components/ui";
import { setCategory } from "@/app/actions";
import type { Ann, Theme, SubjectGroup } from "@/lib/annGroups";

/** Fila compacta de un anuncio: icono de categoría, título, fecha, resumen y texto completo desplegable */
function AnnItem({ a, back }: { a: Ann; back: string }) {
  const c = CAT[a.category] ?? CAT.general;
  return (
    <div className={`ann${a.read ? " read" : ""}`} id={`a${a.id}`}>
      <span title={c.label}>{c.ic}</span>
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="row" style={{ gap: 6 }}><b>{a.title}</b>{!a.read && <span className="pill blue">Nuevo</span>}</div>
        <div className="muted small">{a.published_at ? (a.published_at ?? "").slice(0, 10) : "Sin fecha"}{a.summary ? ` · ${a.summary}` : ""}</div>
        <details><summary>Ver texto completo</summary>
          <div className="quote" style={{ whiteSpace: "pre-wrap" }}>{a.body || "Sin texto."}</div>
          {a.url && <a href={a.url} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }} className="small">Abrir original ↗</a>}
          <form action={setCategory} className="row" style={{ marginTop: 6 }}><input type="hidden" name="id" value={a.id} />
            <select name="category" defaultValue={a.category} style={{ width: "auto" }}>{Object.entries(CAT).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select><button className="btn ghost sm">Reclasificar</button></form>
        </details>
      </div>
      <ReadToggle id={a.id} read={a.read} back={back} />
    </div>
  );
}

const counts = (total: number, unread: number) => <span className="muted small">{total}{unread ? ` · ${unread} sin leer` : ""}</span>;

/** Un tema (Exámenes, Prácticas…) con sus anuncios; los que tratan lo mismo van juntos bajo un subtítulo */
export function AnnTheme({ t, back, open }: { t: Theme; back: string; open: boolean }) {
  return (
    <details className="ann-theme" open={open}>
      <summary><b>{t.label}</b> {counts(t.items.length, t.unread)}</summary>
      {t.clusters.map((c) => c.label ? (
        <div className="ann-cluster" key={c.key}><div className="small"><b>{c.label}</b> <span className="muted">· {c.items.length} anuncios</span></div>
          {c.items.map((a) => <AnnItem key={a.id} a={a} back={back} />)}</div>
      ) : <AnnItem key={c.key} a={c.items[0]} back={back} />)}
    </details>
  );
}

/** Vista completa: una tarjeta por asignatura (y «General / UA»), dentro sus temas */
export function AnnGroups({ groups, back }: { groups: SubjectGroup[]; back: string }) {
  return (
    <>
      <div className="row" style={{ gap: 6, margin: "10px 0" }}>{groups.map((g) => (
        <a key={g.key} href={`#g-${g.key}`} className="pill"><span className="dot" style={{ margin: 0, width: 8, height: 8, background: g.color ?? "var(--muted)" }} />{g.name} · {g.total}{g.important ? " 🔴" : ""}</a>))}</div>
      {groups.map((g) => (
        <details className="card ann-group" key={g.key} id={`g-${g.key}`} open={g.unread > 0 && !g.old} style={{ marginBottom: 12, borderLeft: `6px solid ${g.color ?? "var(--line)"}` }}>
          <summary className="row between"><h2 style={{ margin: 0, color: g.color ?? undefined }}>{g.old ? "🗄️ " : g.general ? "🏛️ " : "📚 "}{g.name}</h2>
            <span className="row" style={{ gap: 6 }}>{g.important > 0 && <span className="pill red">🔴 {g.important} importante{g.important > 1 ? "s" : ""}</span>}{counts(g.total, g.unread)}</span></summary>
          {/* en General los temas empiezan plegados salvo que traigan algo de las dos últimas semanas sin leer */}
          {g.themes.map((t) => <AnnTheme key={t.key} t={t} back={back} open={g.general ? !g.old && t.items.some((a) => !a.read && (a.published_at ?? "") >= recent()) : t.unread > 0} />)}
        </details>
      ))}
    </>
  );
}

const recent = () => new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
