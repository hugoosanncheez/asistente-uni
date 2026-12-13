import Link from "next/link";
import { updateTask, missTask, toggleRead, deleteTopic, renameTopic, renamePractice, deletePractice } from "@/app/actions";
import { TOPIC_STATUS } from "@/lib/planner";
import { TopicStatusButtons } from "@/components/TopicStatusButtons";

export const SubjectTag = ({ name, color }: { name?: string | null; color?: string | null }) =>
  name ? <span className="pill" style={{ background: (color ?? "#888") + "22", color: color ?? "inherit" }}>● {name}</span> : null;

export const ConfPill = ({ c }: { c?: string | null }) =>
  c === "confirmed" ? <span className="pill green">🟢 Confirmada</span> : c === "needs_review" ? <span className="pill red">🔴 Necesita confirmación</span> : <span className="pill orange">🟡 Detectada por IA</span>;

export const CAT: Record<string, { label: string; cls: string; ic: string }> = {
  important: { label: "IMPORTANTE", cls: "red", ic: "🔴" }, task: { label: "TAREA", cls: "orange", ic: "🟠" },
  info: { label: "INFORMACIÓN", cls: "blue", ic: "🔵" }, general: { label: "GENERAL", cls: "", ic: "⚪" },
};

export function SearchBar({ q = "" }: { q?: string }) {
  return (
    <form action="/search" className="search"><input name="q" defaultValue={q} placeholder="🔎 Buscar: «examen marketing», «tema 3 economía», «trabajos pendientes»…" /></form>
  );
}

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="top">
      <div className="grow"><h1>{title}</h1>{sub && <div className="muted">{sub}</div>}</div>{children}
    </div>
  );
}

/** Estado de estudio de un tema: ✎ resumen hecho · ✗ sin estudiar · ✓ estudiado · ★ repasado (me lo sé bien) */
const TOPIC_BTNS = [["summarized", "✎", "Resumen hecho", "sum"], ["not_started", "✗", "Sin estudiar", "no"], ["studied", "✓", "Estudiado", "ok"], ["reviewed", "★", "Repasado: me lo sé bien", "star"]] as const;

/** Estado de una práctica: ✗ sin hacer · ✓ hecha */
const PRACTICE_BTNS = [["pending", "✗", "Sin hacer", "no"], ["done", "✓", "Hecha", "ok"]] as const;

export function TopicStatus({ id, status, practice }: { id: number; status: string; back?: string; practice?: boolean }) {
  return <TopicStatusButtons key={`${id}-${status}`} id={id} status={status} practice={practice} btns={practice ? PRACTICE_BTNS : TOPIC_BTNS} />;
}

/** Menú «⋯» de un tema: renombrar o quitar (en dos pasos para no borrar sin querer) */
export function TopicMenu({ id, title, back, practice }: { id: number; title: string; back: string; practice?: boolean }) {
  return (
    <details style={{ display: "inline-block" }}>
      <summary title="Renombrar o quitar" style={{ listStyle: "none", cursor: "pointer", padding: "2px 8px" }}>⋯</summary>
      <div className="card" style={{ position: "absolute", right: 16, zIndex: 5, padding: 10, minWidth: 240 }}>
        <form action={practice ? renamePractice : renameTopic} className="row" style={{ gap: 4 }}>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
          <input name="title" defaultValue={title} /><button className="btn ghost sm">Renombrar</button>
        </form>
        <form action={practice ? deletePractice : deleteTopic} style={{ marginTop: 8 }}>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
          <button className="btn danger sm">🗑️ Quitar {practice ? "esta práctica" : "este tema"}</button>
          {!practice && <div className="muted small" style={{ marginTop: 4 }}>También se quita de los exámenes que lo incluían.</div>}
        </form>
      </div>
    </details>
  );
}

export const TASK_STATUS = { pending: ["🔴", "Pendiente"], in_progress: ["🟡", "En progreso"], done: ["🟢", "Completada"] } as const;

export function TaskStatus({ id, status, back }: { id: number; status: string; back: string }) {
  const done = status === "done";
  return (
    <div className="row" style={{ gap: 6 }}>
      <form action={updateTask}>
        <input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={done ? "pending" : "done"} /><input type="hidden" name="back" value={back} />
        <button className={`btn sm ${done ? "" : "ghost"}`} title={done ? "Hecha (pulsa para deshacer)" : "Marcar como hecha"} style={{ fontSize: "1.1rem", minWidth: 40, color: "#30a46c" }}>✔</button>
      </form>
      {!done && (
        <form action={missTask}>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
          <button className="btn sm ghost" title="No la he hecho hoy: pasar al día siguiente" style={{ fontSize: "1.1rem", minWidth: 40, color: "#e5484d" }}>✖</button>
        </form>
      )}
    </div>
  );
}

export function ReadToggle({ id, read, back }: { id: number; read: number; back: string }) {
  return (
    <form action={toggleRead}><input type="hidden" name="id" value={id} /><input type="hidden" name="read" value={read ? 0 : 1} /><input type="hidden" name="back" value={back} />
      <button className="btn ghost sm">{read ? "Marcar no leído" : "Marcar leído"}</button></form>
  );
}

export function Empty({ children }: { children: React.ReactNode }) { return <div className="muted" style={{ padding: "12px 0" }}>{children}</div>; }
export { Link };
