// Datos de ejemplo para probar la interfaz:  npx tsx scripts/demo.ts   (se borran en Configuración → Eliminar todos mis datos)
import { importIcs, ingestText, upsertTask, findSubject } from "@/lib/ingest";
import { addDays, today } from "@/lib/dates";
import { setSetting } from "@/lib/db";

const d = (n: number) => addDays(today(), n);
const ics = (uid: string, sum: string, day: string, h1: string, h2: string, loc: string) => `BEGIN:VEVENT\nUID:${uid}\nSUMMARY:${sum}\nDTSTART:${day.replace(/-/g, "")}T${h1}00\nDTEND:${day.replace(/-/g, "")}T${h2}00\nLOCATION:${loc}\nEND:VEVENT\n`;
const fmt = (s: string) => `${s.slice(8)}/${s.slice(5, 7)}`;

(async () => {
  const mon = addDays(today(), -((new Date().getDay() + 6) % 7));
  const evs = [["MARKETING (TE)", 0, "09:00", "11:00", "Aula 12"], ["MATEMÁTICAS (TE)", 0, "11:00", "13:00", "Aula 4"], ["ECONOMÍA (TE)", 0, "16:00", "18:00", "Aula 7"], ["MARKETING (PR)", 2, "10:00", "12:00", "Lab 2"], ["MATEMÁTICAS (PR)", 3, "09:00", "11:00", "Aula 4"], ["ECONOMÍA (TE)", 4, "12:00", "14:00", "Aula 7"]] as const;
  let ical = "BEGIN:VCALENDAR\n";
  for (const w of [0, 1, 2]) evs.forEach(([n, off, a, b, l], i) => (ical += ics(`demo-${w}-${i}`, `3401${i} - ${n}`, addDays(mon, off + 7 * w), a.replace(":", ""), b.replace(":", ""), l)));
  console.log(importIcs(ical + "END:VCALENDAR", "schedule"));
  const mk = findSubject("MARKETING")!, ma = findSubject("MATEMÁTICAS")!, ec = findSubject("ECONOMÍA")!;
  await ingestText({ kind: "document", subjectId: mk, title: "Programa Marketing", text: "Tema 1: Introducción al marketing\nTema 2: Comportamiento del consumidor\nTema 3: Marketing digital\nTema 4: Estrategia de producto\nTema 5: Precio y distribución" });
  await ingestText({ kind: "announcement", subjectId: mk, title: "Examen final", text: `El examen será el ${fmt(d(46))} a las 10:00 en el Aula 3 y entran los temas 1, 2, 3 y 4.` });
  await ingestText({ kind: "announcement", subjectId: mk, title: "Aclaración", text: "Recordad que el tema 4 no entra en el examen." });
  await ingestText({ kind: "announcement", subjectId: ma, title: "Parcial", text: `El examen parcial será el ${fmt(d(5))} y entran los temas 1 y 2.` });
  await ingestText({ kind: "announcement", subjectId: ec, title: "Práctica", text: `Hay que entregar la práctica 1 antes del ${fmt(d(1))}.` });
  await ingestText({ kind: "announcement", subjectId: ec, title: "Cambio de aula", text: "Esta semana la clase será en el aula 9. Recuerda traer calculadora." });
  upsertTask("manual", "demo-1", { subject_id: mk, title: "Trabajo de Marketing", description: "Análisis de campaña digital", due: d(1) });
  upsertTask("manual", "demo-2", { subject_id: ma, title: "Estudiar Tema 2", due: d(3) });
  upsertTask("manual", "demo-3", { subject_id: mk, title: "Proyecto final", due: d(9), kind: "trabajo" });
  setSetting("onboarded", "1");
})();
