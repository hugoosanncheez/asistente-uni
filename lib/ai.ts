import { findDates, today } from "./dates";

export type ExamFinding = {
  subject?: string; date?: string; time?: string; place?: string; kind?: string;
  topics_in: number[]; topics_out: number[]; quote: string;
};
export type TaskFinding = { subject?: string; title: string; due?: string; description?: string; kind?: string; quote: string };
export type Extraction = {
  category: "important" | "task" | "info" | "general"; summary: string;
  exams: ExamFinding[]; tasks: TaskFinding[]; syllabus: { number: number; title: string }[]; by: "ai" | "local";
};

export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;
const MODEL = () => process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";

export async function claude(system: string, user: string, maxTokens = 2000): Promise<string> {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODEL(), max_tokens: maxTokens, system, messages: [{ role: "user", content: user }] }),
  });
  if (!r.ok) throw new Error(`Claude API ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return (j.content ?? []).map((c: any) => c.text ?? "").join("");
}

const SYSTEM = `Eres un extractor de información académica para un estudiante universitario. Recibes un texto de un profesor/asignatura.
REGLAS ESTRICTAS:
- Extrae SOLO lo que el texto dice de forma explícita. Nunca inventes fechas, temas, horas ni lugares. Si falta, omite el campo.
- "quote" debe ser una cita LITERAL y corta del texto que justifique el dato.
- Fechas en formato YYYY-MM-DD (hoy es {TODAY}; si no se indica año, usa la próxima ocurrencia). Horas HH:mm.
- topics_in: números de tema que SÍ entran (expande rangos "1-5" a 1,2,3,4,5). topics_out: números que se dice que NO entran.
- category: "important" (cambio de fecha/aula/examen/urgente), "task" (hay que entregar/hacer algo), "info" (información útil sin urgencia: aula, material), "general" (sin acción).
- summary: 1-2 frases en español, fieles al texto.
- syllabus: solo si el texto lista el temario (número y título de cada tema).
Responde ÚNICAMENTE con JSON válido con esta forma:
{"category":"","summary":"","exams":[{"subject":"","date":"","time":"","place":"","kind":"","topics_in":[],"topics_out":[],"quote":""}],"tasks":[{"subject":"","title":"","due":"","description":"","kind":"tarea|trabajo|entrega","quote":""}],"syllabus":[{"number":1,"title":""}]}`;

export async function extract(text: string, hint: { subject?: string; title?: string }): Promise<Extraction> {
  const body = text.slice(0, 12000);
  if (aiEnabled()) {
    try {
      const out = await claude(SYSTEM.replace("{TODAY}", today()), `Asignatura (si se conoce): ${hint.subject ?? "desconocida"}\nTítulo: ${hint.title ?? ""}\n\nTEXTO:\n${body}`);
      const json = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1));
      return {
        category: ["important", "task", "info", "general"].includes(json.category) ? json.category : "general",
        summary: String(json.summary ?? "").slice(0, 500),
        exams: (json.exams ?? []).map((e: any) => ({ ...e, topics_in: (e.topics_in ?? []).map(Number).filter(Boolean), topics_out: (e.topics_out ?? []).map(Number).filter(Boolean), quote: String(e.quote ?? "") })),
        tasks: (json.tasks ?? []).filter((t: any) => t.title).map((t: any) => ({ ...t, quote: String(t.quote ?? "") })),
        syllabus: (json.syllabus ?? []).filter((s: any) => s.number && s.title),
        by: "ai",
      };
    } catch (e) { console.error("[ai] fallo, uso extractor local:", (e as Error).message); }
  }
  return localExtract(body);
}

/** Extractor por reglas (sin IA): conservador, solo patrones explícitos. */
export function localExtract(text: string): Extraction {
  const sentences = text.split(/(?<=[.!?\n])\s+/).map((s) => s.trim()).filter(Boolean);
  const exams: ExamFinding[] = [];
  const tasks: TaskFinding[] = [];
  const syllabus: { number: number; title: string }[] = [];
  const parseNums = (s: string) => {
    const nums = new Set<number>();
    for (const r of s.matchAll(/(\d+)\s*(?:-|–|a|al|hasta el)\s*(\d+)/g)) for (let i = +r[1]; i <= +r[2] && i < 60; i++) nums.add(i);
    for (const n of s.matchAll(/\d+/g)) nums.add(+n[0]);
    return [...nums];
  };
  let cur: ExamFinding | null = null;
  for (const s of sentences) {
    const isExam = /\b(examen|prueba|parcial|control|test|evaluaci[oó]n)\b/i.test(s);
    const dates = findDates(s);
    const topics = s.match(/\btemas?\s+((?:\d+\s*(?:-|–|,|y|e|a|al)?\s*)+)/i);
    const neg = /\bno\s+(entra|entran|entrar[aá]n?|se\s+eval[uú]a)/i.test(s);
    if (isExam && (dates.length || topics)) {
      const e: ExamFinding = { date: dates[0], time: s.match(/\b(\d{1,2})[:.](\d{2})\s*(?:h|horas)?\b/)?.[0]?.replace(/[^\d:.]/g, "").replace(".", ":"), topics_in: [], topics_out: [], quote: s.slice(0, 240) };
      if (topics) (neg ? e.topics_out : e.topics_in).push(...parseNums(topics[1]));
      exams.push(e); cur = e;
    } else if (topics && neg) {
      const target = cur ?? { topics_in: [], topics_out: [], quote: s.slice(0, 240) } as ExamFinding;
      target.topics_out.push(...parseNums(topics[1]));
      if (!cur) exams.push(target);
    } else if (topics && cur && /\b(entra|entran|incluye|comprende|materia)\b/i.test(s)) {
      cur.topics_in.push(...parseNums(topics[1]));
    }
    if (!isExam && /\b(entrega|entregar|entregad|subir|presentar)\b/i.test(s) && dates.length)
      tasks.push({ title: s.slice(0, 80), due: dates[0], quote: s.slice(0, 240), kind: "entrega" });
  }
  for (const l of text.split("\n")) {
    const m = l.match(/^\s*(?:tema|unidad)\s+(\d+)\s*[:.\-–]\s*(.{3,100})$/i);
    if (m) syllabus.push({ number: +m[1], title: m[2].trim() });
  }
  const category = exams.length || /\b(cambio|aplaza|adelanta|suspend|cancel)/i.test(text) ? "important" : tasks.length ? "task" : /\b(aula|enlace|material|recuerda|informaci[oó]n)\b/i.test(text) ? "info" : "general";
  return { category, summary: sentences.slice(0, 2).join(" ").slice(0, 300), exams, tasks, syllabus, by: "local" };
}
