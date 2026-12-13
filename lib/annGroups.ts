// Agrupación de anuncios por asignatura → tema → asunto concreto (reglas fijas, sin IA)

const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

type Rule = readonly [key: string, label: string, re: RegExp];

/** Temas dentro de una asignatura (el orden importa: gana la primera regla que encaja) */
const SUBJECT_THEMES: Rule[] = [
  ["exams", "🧠 Exámenes y controles", /examen|control|parcial|prueba|experimento|convocatoria/],
  ["practices", "🧪 Prácticas y entregas", /practica|entrega|trabajo|ejercicio|tarea/],
  ["classes", "🏫 Clases, horarios y aulas", /clase|horario|aula|grupo|delegad|tutoria|calendario/],
  ["materials", "📄 Materiales y apuntes", /material|apuntes|diapositiva|transparencia|tema \d|pdf/],
  ["grades", "📊 Notas y calificaciones", /nota|calificaci|revision/],
];

/** Temas de los anuncios generales de la UA / facultad */
const GENERAL_THEMES: Rule[] = [
  ["admin", "🏛️ Trámites y avisos de la UA", /tasa|recibo|parada tecnica|graduacion|bienvenida|comenzar el curso|tiu\b|tarjeta de identificacion/],
  ["jobs", "💼 Prácticas, empleo y salidas profesionales", /practicas|empleo|trabaja|salidas profesionales|desayuno|deloitte|auditor|economistas|crc|brujula|marca personal|tecnicos comerciales|meeting point/],
  ["mobility", "✈️ Movilidad e internacional", /movilidad|international|internacional|erasmus/],
  ["campus", "🎭 Cultura, deporte y vida universitaria", /paranin|paranimf|cultura|mua\b|deport|cadu|debate|guitarra|bienestar|botella|taller/],
  ["courses", "🎓 Cursos, charlas y conferencias", /\bcurso (?!\d|academico)|microcredencial|patec|conferencia|charla|tertulia|mentor|desarrollo personal/],
  ["grants", "💰 Becas, ayudas y premios", /beca|ayuda|premio/],
  ["entre", "🚀 Emprendimiento, concursos y simulación", /emprend|aceleradora|plan de negocio|concurso|manga|simulacion|campeonato bugamap|olimpiada/],
  ["surveys", "📝 Encuestas y estudios", /encuesta|estudio|guesss|colaboracion/],
];

/** Lo publicado antes de este día es de cursos anteriores */
const COURSE_START = "2026-08-01";

const ITEM_NAMES: Record<string, string> = { control: "Control", practica: "Práctica", examen: "Examen", parcial: "Parcial", experimento: "Experimento", entrega: "Entrega" };

/** Asunto concreto para juntar anuncios sobre lo mismo: «Control 1», «Práctica 2»… o el mismo título repetido */
export function itemKey(a: { title: string; summary?: string | null }): { key: string; label: string } {
  const t = norm(a.title);
  const m = t.match(/\b(control|practica|examen|parcial|experimento|entrega)\s+(\d+)/) ?? (norm(a.summary ?? "").match(/\b(control|practica|parcial)\s+(\d+)/));
  if (m) return { key: `${m[1]}-${m[2]}`, label: `${ITEM_NAMES[m[1]]} ${m[2]}` };
  const k = t.replace(/\b(19|20)\d{2}(\s*[\/-]\s*\d{2,4})?\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  return { key: `t-${k}`, label: a.title.replace(/^["«]|["»]$/g, "") };
}

export type Ann = { id: number; title: string; summary?: string | null; body?: string | null; category: string; read: number; published_at?: string | null; url?: string | null; subject_id?: number | null; sname?: string | null; color?: string | null };
export type Cluster = { key: string; label: string | null; items: Ann[] };
export type Theme = { key: string; label: string; items: Ann[]; clusters: Cluster[]; unread: number };
export type SubjectGroup = { key: string; name: string; color: string | null; general: boolean; old?: boolean; themes: Theme[]; total: number; unread: number; important: number };

function theme(a: Ann, general: boolean): [string, string] {
  const text = norm(`${a.title} ${a.summary ?? ""}`);
  const r = (general ? GENERAL_THEMES : SUBJECT_THEMES).find(([, , re]) => re.test(text));
  return r ? [r[0], r[1]] : ["other", "📌 Otros"];
}

const byDate = (a: Ann, b: Ann) => (b.published_at ?? "").localeCompare(a.published_at ?? "");

function themesOf(rows: Ann[], general: boolean): Theme[] {
  const rules = general ? GENERAL_THEMES : SUBJECT_THEMES;
  const order = [...rules.map(([k]) => k), "other"];
  const map = new Map<string, Theme>();
  for (const a of rows) {
    const [k, label] = theme(a, general);
    if (!map.has(k)) map.set(k, { key: k, label, items: [], clusters: [], unread: 0 });
    const t = map.get(k)!; t.items.push(a); if (!a.read) t.unread++;
  }
  for (const t of map.values()) {
    t.items.sort(byDate);
    const cl = new Map<string, Cluster>();
    for (const a of t.items) { const { key, label } = itemKey(a); if (!cl.has(key)) cl.set(key, { key, label, items: [] }); cl.get(key)!.items.push(a); }
    // los asuntos con varios anuncios llevan subtítulo; los sueltos van tal cual, por fecha
    t.clusters = [...cl.values()].map((c) => (c.items.length > 1 ? c : { ...c, label: null }));
  }
  return [...map.values()].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}

/** Primer nivel: una asignatura por grupo (primero las que tienen algo sin leer o importante), luego «General / UA» y al final «Cursos anteriores» */
export function groupAnnouncements(rows: Ann[]): SubjectGroup[] {
  const bySubj = new Map<string, Ann[]>();
  for (const a of rows) { const k = a.subject_id ? String(a.subject_id) : (a.published_at ?? "") < COURSE_START ? "old" : "general"; if (!bySubj.has(k)) bySubj.set(k, []); bySubj.get(k)!.push(a); }
  const groups = [...bySubj.entries()].map(([k, items]): SubjectGroup => ({
    key: k, general: k === "general" || k === "old", old: k === "old", name: k === "general" ? "General / UA" : k === "old" ? "Cursos anteriores" : items[0].sname ?? "Asignatura", color: k === "general" || k === "old" ? null : items[0].color ?? null,
    themes: themesOf(items, k === "general" || k === "old"), total: items.length, unread: items.filter((a) => !a.read).length,
    important: items.filter((a) => a.category === "important" && !a.read).length,
  }));
  return groups.sort((a, b) => +!!a.old - +!!b.old || +a.general - +b.general || +!(a.unread || a.important) - +!(b.unread || b.important) || b.important - a.important || a.name.localeCompare(b.name));
}

/** Solo los temas de una asignatura (pestaña Anuncios de la ficha) */
export const groupSubjectAnnouncements = (rows: Ann[]) => themesOf(rows, false);
