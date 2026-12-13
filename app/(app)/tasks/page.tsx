import { all } from "@/lib/db";
import { today, daysUntil, relDays, urgency, fmtWhen } from "@/lib/dates";
import { rollTasks } from "@/lib/reminders";
import { taskArea } from "@/lib/calendar";
import { PageHead, SubjectTag, ConfPill, TaskStatus, Empty } from "@/components/ui";
import { addTask, updateTask, deleteTask } from "../../actions";

export default async function Tasks() {
  rollTasks();
  const t0 = today();
  const subjects = all<any>("SELECT id,name FROM subjects WHERE hidden=0 ORDER BY name");
  const tasks = all<any>("SELECT t.*, s.name sname, s.color FROM tasks t LEFT JOIN subjects s ON s.id=t.subject_id WHERE t.deleted=0 ORDER BY (t.status='done'), (t.due IS NULL), t.due, t.priority DESC");
  const areaOf = taskArea;
  const groups = [
    { key: "asignatura", title: "📚 Tareas de asignaturas", sub: "Resúmenes, prácticas, entregas y trabajos", list: tasks.filter((t) => areaOf(t) === "asignatura") },
    { key: "uni", title: "🏛️ Gestiones de la universidad", sub: "Pagos, trámites, matrícula y otros asuntos", list: tasks.filter((t) => areaOf(t) === "uni") },
  ];
  return (
    <>
      <PageHead title="📝 Tareas" sub="Tareas, trabajos y entregas">
      </PageHead>
      {groups.map((g) => (
      <div className="card" key={g.key} style={{ marginBottom: 18 }}>
        <h2>{g.title} <span className="muted small">({g.list.length})</span></h2>
        <div className="muted small">{g.sub}</div>
        {g.list.length ? g.list.map((t) => {
          const d = t.due ? daysUntil(t.due, t0) : null;
          return (
            <div className="item" key={t.id} style={{ opacity: t.status === "done" ? 0.55 : 1 }}>
              <div className="grow">
                <div className="row"><b style={{ textDecoration: t.status === "done" ? "line-through" : "none" }}>{t.title}</b><SubjectTag name={t.sname} color={t.color} />
                  <span className="pill">{t.kind}</span>{t.confidence === "ai" && <ConfPill c="ai" />}</div>
                {t.description && <div className="muted small" style={{ maxWidth: 700 }}>{t.description.slice(0, 220)}</div>}
                <div className="row small" style={{ marginTop: 4 }}>
                  <span>📅 {fmtWhen(t.due)}</span>{!!t.auto_postpone && t.status !== "done" && <span className="pill">↪ se pospone cada día</span>}{t.daily_reminder && t.status !== "done" && <span className="pill">🔔 cada día {t.daily_reminder}</span>}{d !== null && t.status !== "done" && <span className={`pill ${urgency(d)}`}>{relDays(d)}</span>}
                  <span>{"⭐".repeat(t.priority)}</span>{t.est_minutes && <span>⏱ {t.est_minutes} min</span>}
                  {t.uacloud_url && <a href={t.uacloud_url} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>Abrir en UACloud/Moodle ↗</a>}
                  {t.doc_url && <a href={t.doc_url} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>📄 Documento</a>}
                </div>
                <details><summary>Editar</summary>
                  <form action={updateTask} className="form inline" style={{ marginTop: 6 }}>
                    <input type="hidden" name="id" value={t.id} /><input type="hidden" name="edit" value="1" />
                    <label className="l">Sección<select name="area" defaultValue={areaOf(t)}><option value="asignatura">Asignaturas</option><option value="uni">Universidad</option></select></label>
                    <label className="l">Prioridad<select name="priority" defaultValue={t.priority}><option value="1">Baja</option><option value="2">Media</option><option value="3">Alta</option></select></label>
                    <label className="l">Tiempo (min)<input type="number" name="est_minutes" defaultValue={t.est_minutes ?? ""} /></label>
                    <label className="l">Fecha límite<input name="due" type="date" defaultValue={t.due?.slice(0, 10) ?? ""} /></label>
                    <label className="l">Documento (URL)<input name="doc_url" defaultValue={t.doc_url ?? ""} /></label>
                    <label className="l">🔔 Recordarme cada día a las<input type="time" name="daily" defaultValue={t.daily_reminder ?? ""} /></label>
                    <label className="l" style={{ flexDirection: "row", gap: 6, alignItems: "center" }}><input type="checkbox" name="postpone" defaultChecked={!!t.auto_postpone} style={{ width: "auto" }} />Posponer al día siguiente si no la hago</label>
                    <button className="btn sm">Guardar</button>
                  </form>
                  <form action={deleteTask}><input type="hidden" name="id" value={t.id} /><button className="btn danger sm" style={{ marginTop: 6 }}>Eliminar</button></form>
                </details>
              </div>
              <TaskStatus id={t.id} status={t.status} back="/tasks" />
            </div>);
        }) : <Empty>No hay tareas en esta sección.</Empty>}
      </div>))}
      <div className="card" style={{ marginTop: 18 }}>
        <h2>➕ Nueva tarea</h2>
        <form action={addTask} className="form">
          <div className="form inline">
            <label className="l">Nombre<input name="title" required /></label>
            <label className="l">Asignatura<select name="subject_id"><option value="">—</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label className="l">Sección<select name="area"><option value="">Automática</option><option value="asignatura">Asignaturas</option><option value="uni">Universidad</option></select></label>
            <label className="l">Tipo<select name="kind"><option>tarea</option><option>trabajo</option><option>entrega</option></select></label>
            <label className="l">Fecha límite<input type="date" name="due" /></label>
            <label className="l">Hora<input type="time" name="time" /></label>
          </div>
          <textarea name="description" placeholder="Descripción" style={{ minHeight: 60 }} />
          <div><button className="btn">Crear</button></div>
        </form>
      </div>
    </>
  );
}
