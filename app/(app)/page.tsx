import { redirect } from "next/navigation";
import Link from "next/link";
import { all, get, getSetting } from "@/lib/db";
import { today, fmtLong, daysUntil, relDays, urgency, timeOf, fmtWhen } from "@/lib/dates";
import { buildAgenda, classesOn, upcomingBuckets, counts } from "@/lib/planner";
import { SearchBar, PageHead, SubjectTag, CAT, Empty } from "@/components/ui";
import { classColor } from "@/lib/calendar";
import { officialExamsImported } from "@/lib/reminders";
import { pushDevices } from "@/lib/push";
import { markNotifsRead } from "../actions";

export default async function Home() {
  const c = counts();
  if (!getSetting("onboarded") && c.subjects === 0) redirect("/onboarding");
  const t0 = today();
  const classes = classesOn(t0);
  const agenda = buildAgenda();
  const todayAgenda = agenda.filter((a) => a.bucket === "HOY");
  const exams = all<any>("SELECT e.*, s.name sname, s.color FROM exams e JOIN subjects s ON s.id=e.subject_id WHERE e.deleted=0 AND e.date>=? ORDER BY e.date LIMIT 3", t0);
  const important = all<any>("SELECT a.*, s.name sname, s.color FROM announcements a LEFT JOIN subjects s ON s.id=a.subject_id WHERE a.read=0 AND a.category IN ('important','task') ORDER BY a.published_at DESC LIMIT 4");
  const changes = all<any>("SELECT * FROM changes WHERE seen=0 ORDER BY at DESC LIMIT 6");
  const notifs = all<any>("SELECT * FROM notifications WHERE read=0 ORDER BY created_at DESC LIMIT 6");
  const buckets = upcomingBuckets();
  const lvl = { red: "🔴", orange: "🟠", yellow: "🟡", gray: "⚪" } as const;

  return (
    <>
      <PageHead title="Hoy" sub={fmtLong(t0)}><SearchBar /></PageHead>

      {(changes.length > 0 || notifs.length > 0) && (
        <div className="card warn" style={{ marginBottom: 14 }}>
          <div className="row between"><h2 style={{ margin: 0 }}>🔔 Novedades</h2><form action={markNotifsRead}><button className="btn ghost sm">Marcar vistas</button></form></div>
          {changes.map((ch) => <div key={ch.id} className="small" style={{ marginTop: 6 }}>⚠️ <b>CAMBIO DETECTADO</b> · {ch.label}: {ch.old ?? "—"} → {ch.new ?? "—"}</div>)}
          {notifs.map((n) => <div key={n.id} className="small" style={{ marginTop: 6 }}>🔔 <Link href={n.link ?? "/"}><b>{n.title}</b> {n.body}</Link></div>)}
        </div>
      )}

      {pushDevices() === 0 && (
        <div className="card" style={{ marginBottom: 14 }}>📱 <b>Avisos de examen en el móvil:</b> aún no hay ningún dispositivo. <Link href="/settings#push" style={{ color: "var(--accent)" }}><b>Actívalos aquí →</b></Link></div>)}
      {!officialExamsImported() && (
        <div className="card" style={{ marginBottom: 14 }}>🧠 <b>Exámenes oficiales:</b> ya tienes las <b>fechas</b> de la convocatoria ordinaria (guías docentes); faltan <b>horas y aulas</b>. Cuando la UA publique el iCal de exámenes (UACloud → Horarios), súbelo en <Link href="/integrations" style={{ color: "var(--accent)" }}>Integraciones</Link>.</div>)}
      <div className="grid g2">
        <div className="card">
          <h2>⏰ Clases de hoy</h2>
          {classes.length ? classes.map((e) => (
            <div className="item" key={e.id}><span className="dot" style={{ background: classColor(e.variant), width: 14, height: 14, borderRadius: 4 }} />
              <div><b>{timeOf(e.start)}{e.end ? ` – ${timeOf(e.end)}` : ""}</b> · {e.title}<div className="muted small">{e.place ?? ""}</div></div></div>
          )) : <Empty>No tienes clases hoy 🎉</Empty>}
        </div>
        <div className="card">
          <h2>✅ ¿Qué tengo que hacer hoy?</h2>
          {todayAgenda.length ? todayAgenda.slice(0, 6).map((a, i) => (
            <Link href={a.href} className="item" key={i}><span>{({ red: "🔴", orange: "🟠", yellow: "🟡" } as any)[a.level]}</span>
              <div className="grow"><b>{a.title}</b><div className="muted small">{a.subject} · {a.why}</div></div><span className="pill">{a.minutes} min</span></Link>
          )) : <Empty>Nada urgente. Revisa lo que viene abajo.</Empty>}
          <Link href="/plan" className="small" style={{ color: "var(--accent)" }}>Ver mañana, esta semana y plan de estudio →</Link>
        </div>
        <div className="card">
          <h2>🧠 Próximos exámenes</h2>
          {exams.length ? exams.map((e) => { const d = daysUntil(e.date, t0); return (
            <Link href="/exams" className="item" key={e.id}><span className="dot" style={{ background: e.color }} />
              <div className="grow"><b>{e.sname}</b><div className="muted small">{fmtWhen(e.time ? `${e.date}T${e.time}` : e.date)} {e.place ? "· " + e.place : ""}</div></div>
              <span className={`pill ${urgency(d)}`}>{relDays(d)}</span></Link>); }) : <Empty>No hay exámenes registrados.</Empty>}
        </div>
        <div className="card">
          <h2>📢 Avisos importantes</h2>
          {important.length ? important.map((a) => (
            <Link href="/announcements" className="item" key={a.id}><span>{CAT[a.category].ic}</span>
              <div><b>{a.title}</b><div className="muted small">{a.sname} · {a.summary ?? ""}</div></div></Link>
          )) : <Empty>Sin avisos importantes sin leer.</Empty>}
        </div>
      </div>

      <h2 style={{ marginTop: 26 }}>📆 Próximos días</h2>
      <div className="grid g3">
        {buckets.length ? buckets.map((b) => (
          <div className="card" key={b.label}>
            <h3>{lvl[b.level as keyof typeof lvl]} {b.label}</h3>
            {b.items.slice(0, 8).map((i, k) => (
              <Link href={i.href} className="item" key={k} style={{ padding: "6px 0" }}>
                <span className="dot" style={{ background: i.color ?? "var(--muted)" }} />
                <div><div>{i.kind === "exam" ? "🧠 " : i.kind === "task" ? "📝 " : "📌 "}{i.title}</div><div className="muted small">{fmtWhen(i.time ? `${i.date}T${i.time}` : i.date)}</div></div>
              </Link>
            ))}
          </div>
        )) : <Empty>Todavía no hay fechas próximas.</Empty>}
      </div>
      <p className="muted small" style={{ marginTop: 20 }}>Última sincronización: {getSetting("last_sync") ? new Date(getSetting("last_sync")!).toLocaleString("es-ES") : "nunca"} · <Link href="/integrations" style={{ color: "var(--accent)" }}>Integraciones</Link></p>
      <span hidden>{get("select 1") ? "" : ""}{SubjectTag.name}</span>
    </>
  );
}
