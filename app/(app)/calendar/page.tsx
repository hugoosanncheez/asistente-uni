import Link from "next/link";
import { today, addDays, mondayOf, parseYmd, MONTHS } from "@/lib/dates";
import { entriesBetween, KIND_COLOR, KIND_LABEL, VARIANT_COLOR, VARIANT_LABEL, classColor, type Entry } from "@/lib/calendar";
import { PageHead } from "@/components/ui";
import { buildStudyPlan } from "@/lib/studyplan";

const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const SHOWN = ["exam", "task", "study"] as const; // clases, exámenes, tareas y estudio (sin avisos, eventos ni entregas)

export default async function Calendar({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  const { d = today() } = await searchParams;
  const t0 = today();
  const from = mondayOf(d), to = addDays(from, 6);
  const a = parseYmd(from), b = parseYmd(to);
  const title = a.getMonth() === b.getMonth()
    ? `${a.getDate()} – ${b.getDate()} de ${MONTHS[a.getMonth()]} ${b.getFullYear()}`
    : `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
  const entries = entriesBetween(from, to).filter((e) => e.kind === "class" || (SHOWN as readonly string[]).includes(e.kind));
  for (const day of buildStudyPlan(from).days) if (day.date >= from && day.date <= to) for (const bl of day.blocks) entries.push({ date: day.date, time: bl.start, end: bl.end, title: `📖 ${bl.subject}: ${bl.what}`, kind: "study", href: "/study", color: bl.color });
  entries.sort((x, y) => x.date.localeCompare(y.date) || (x.time ?? "").localeCompare(y.time ?? ""));
  const studySubjects = [...new Map(entries.filter((e) => e.kind === "study" && e.color).map((e) => [e.color, { name: e.title.slice(3).split(":")[0], color: e.color! }])).values()];
  const by = new Map<string, Entry[]>();
  for (const e of entries) by.set(e.date, [...(by.get(e.date) ?? []), e]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const colorOf = (e: Entry) => e.color ?? (e.kind === "class" ? classColor(e.variant) : KIND_COLOR[e.kind]);
  return (
    <div className="wide">
      <PageHead title="📅 Calendario" sub={title}>
        <div className="row"><Link className="btn ghost" href={`?d=${addDays(from, -7)}`} aria-label="Semana anterior">←</Link><Link className="btn ghost" href={`?d=${t0}`}>Hoy</Link><Link className="btn ghost" href={`?d=${addDays(from, 7)}`} aria-label="Semana siguiente">→</Link></div>
      </PageHead>
      <div className="row small" style={{ marginBottom: 12 }}>
        {Object.entries(VARIANT_LABEL).map(([k, l]) => <span key={k}><span className="dot" style={{ display: "inline-block", background: VARIANT_COLOR[k as keyof typeof VARIANT_COLOR], marginRight: 4 }} />{l}</span>)}
        {studySubjects.map((s) => <span key={"s" + s.name}><span className="dot" style={{ display: "inline-block", background: s.color, marginRight: 4 }} />{s.name}</span>)}
        {(["exam", "task"] as const).map((k) => <span key={k}><span className="dot" style={{ display: "inline-block", background: KIND_COLOR[k], marginRight: 4 }} />{KIND_LABEL[k]}</span>)}
      </div>
      <div className="wk">
        {days.map((day, i) => (
          <div key={day} className={`wd ${day === t0 ? "today" : ""} ${day < t0 ? "past" : ""}`}>
            <div className="wh"><span>{DAYS[i]}</span><span className="n">{parseYmd(day).getDate()}</span></div>
            {(by.get(day) ?? []).map((e, j) => (
              <Link key={j} href={e.href} className="we" style={{ background: colorOf(e), color: e.kind === "class" && e.variant !== "practice" ? "#0b2a4a" : "#fff" }} title={e.title}>
                {e.time && <b>{e.end ? `${e.time} – ${e.end}` : e.time}</b>}<span>{e.title}</span>{e.sub && e.kind === "class" && <small>{e.sub}</small>}
              </Link>
            ))}
            {!(by.get(day)?.length) && <div className="muted small" style={{ padding: "6px 2px" }}>Libre</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
