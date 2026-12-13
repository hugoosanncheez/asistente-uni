import Link from "next/link";
import { buildAgenda, studyPlan } from "@/lib/planner";
import { PageHead, Empty } from "@/components/ui";
import { getSetting } from "@/lib/db";

export default function Plan() {
  const agenda = buildAgenda();
  const plan = studyPlan();
  const total = plan.reduce((a, b) => a + b.hours, 0);
  const lvl: any = { red: "🔴", orange: "🟠", yellow: "🟡" };
  return (
    <>
      <PageHead title="¿Qué tengo que hacer?" sub="Ordenado por fecha límite, prioridad, tiempo estimado y cercanía de exámenes" />
      <div className="grid g2">
        <div>
          {(["HOY", "MAÑANA", "ESTA SEMANA"] as const).map((b) => {
            const items = agenda.filter((a) => a.bucket === b);
            return (
              <div className="card" key={b} style={{ marginBottom: 14 }}>
                <h2>{b}</h2>
                {items.length ? items.map((a, i) => (
                  <Link href={a.href} className="item" key={i}><span>{lvl[a.level]}</span>
                    <div className="grow"><b>{a.title}</b><div className="muted small">{a.subject ?? ""} · {a.why}</div></div><span className="pill">{a.minutes >= 60 ? `${Math.floor(a.minutes / 60)}h${a.minutes % 60 ? ` ${a.minutes % 60}min` : ""}` : `${a.minutes} min`}</span></Link>
                )) : <Empty>Nada.</Empty>}
              </div>
            );
          })}
        </div>
        <div className="card" style={{ alignSelf: "start" }}>
          <h2>🗓️ Plan de estudio de esta semana</h2>
          <p className="muted small">Reparto de tus {getSetting("weekly_hours") ?? 12} h semanales según temas sin dominar y fechas de examen (ajustable en Configuración).</p>
          {plan.length ? plan.map((p) => (
            <div key={p.name} style={{ marginBottom: 10 }}>
              <div className="row between"><b style={{ color: p.color }}>{p.name}</b><span>{p.hours} h</span></div>
              <div className="bar"><i style={{ width: `${(p.hours / (plan[0].hours || 1)) * 100}%`, background: p.color }} /></div>
              <div className="muted small">{[...new Set(p.why)].join(" · ")}</div>
            </div>
          )) : <Empty>Sin exámenes ni tareas próximas: no hace falta plan.</Empty>}
          {plan.length > 0 && <div className="muted small">Total: {total} h</div>}
        </div>
      </div>
    </>
  );
}
