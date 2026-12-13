import { buildStudyPlan, hhmm, blockKey } from "@/lib/studyplan";
import { today } from "@/lib/dates";
import { spotifyConnected, spotifyIsPremium } from "@/lib/spotify";
import { ClockView, type ClockItem } from "@/components/ClockView";

export const dynamic = "force-dynamic";

const ICON = { gym: "🏋️", meal: "🍽️", class: "🎓", exam: "🧠", trip: "🚌", off: "🚫" } as const;

/** Reloj grande y, a la derecha, lo que toca estudiar hoy hora a hora (del Plan de estudio) con sus ✓/✗. */
export default function Clock() {
  const day = today(), plan = buildStudyPlan(day);
  const d = plan.days.find((x) => x.date === day) ?? plan.days[0];
  const items: ClockItem[] = [
    ...d.fixed.map((f) => ({ kind: "fixed" as const, start: hhmm(f.s), end: hhmm(f.e), label: `${ICON[f.kind]} ${f.label}` })),
    ...d.blocks.map((b) => ({ kind: "block" as const, start: b.start, end: b.end, startAlt: b.startAlt, label: b.subject, color: b.color, what: b.what, why: b.why, note: b.note, mark: b.mark, k: blockKey(day, b.start, b.subjectId) })),
  ].sort((a, b) => a.start.localeCompare(b.start));
  return <ClockView day={day} items={items} studyMinutes={d.studyMinutes} spotify={spotifyConnected() ? { premium: spotifyIsPremium() } : null} />;
}
