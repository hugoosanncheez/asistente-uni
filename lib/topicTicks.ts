import { all, run, now, getSetting, setSetting } from "./db";

/** Temas (filas de `topics`) a los que se refiere el texto de un bloque del plan: puntos «3.2», o «Tema 3», «Temas 1–4», «temas 5 y 6». */
export function topicsOfBlock(subjectId: number, what: string): { id: number; status: string }[] {
  if (!what || /^\s*❌/.test(what)) return [];
  const topics = all<{ id: number; number: number; title: string; status: string }>("SELECT id,number,title,status FROM topics WHERE subject_id=?", subjectId);
  const byPoints = topics.some((t) => /^\d+\.(\d+|P)\s/.test(t.title));
  // 1) puntos concretos («3.2 …»), solo si la asignatura tiene temario por puntos
  const codes = byPoints ? [...what.matchAll(/(?<![\d.,])(\d{1,2})\.(\d{1,2})(?![\d,])/g)].map((m) => `${+m[1]}.${+m[2]}`) : [];
  const pracs = [...what.matchAll(/Práctica\s+(\d{1,2}(?:-[A-Z])?)\b/g)].map((m) => m[1]);
  const hitCodes = topics.filter((t) => codes.some((c) => t.title.startsWith(c + " ")) || (/^\d+\.P\s/.test(t.title) && pracs.some((p) => new RegExp(`Práctica ${p}:`).test(t.title))));
  if (hitCodes.length) return hitCodes;
  // 2) temas enteros
  const temas = new Set<number>();
  for (const m of what.matchAll(/temas?\s+((?:\d{1,2}\s*(?:[–—-]|,|\by\b|\ba\b)?\s*)+)/gi)) {
    const part = m[1];
    for (const r of part.matchAll(/(\d{1,2})\s*[–—-]\s*(\d{1,2})/g)) for (let n = +r[1]; n <= +r[2]; n++) temas.add(n);
    for (const n of part.match(/\d{1,2}/g) ?? []) temas.add(+n);
  }
  if (!temas.size) return [];
  return topics.filter((t) => { const m = t.title.match(/^(\d+)\.(\d+|P)\s/); return m ? temas.has(+m[1]) : temas.has(t.number); });
}

const KEY = "study_topic_ticks";
type Ticks = Record<string, { id: number; prev: string }[]>;
const read = (): Ticks => { try { return JSON.parse(getSetting(KEY) ?? "{}"); } catch { return {}; } };

/** ✓ en un bloque del plan → sus puntos de Temario pasan a ✓ «Estudiado» (verde). No toca los ★ Repasado ni los ya estudiados. Se guarda lo anterior para deshacerlo. */
export function tickTopics(key: string, subjectId: number, what: string) {
  const hit = topicsOfBlock(subjectId, what).filter((t) => ["not_started", "summarized", "in_progress"].includes(t.status));
  if (!hit.length) return 0;
  for (const t of hit) run("UPDATE topics SET status='studied', updated_at=? WHERE id=?", now(), t.id);
  const ticks = read(); ticks[key] = [...(ticks[key] ?? []), ...hit.map((t) => ({ id: t.id, prev: t.status }))];
  setSetting(KEY, JSON.stringify(ticks));
  return hit.length;
}

/** Quitar ese ✓ (o cambiarlo a ✗) devuelve los puntos a como estaban, si siguen en ✓ Estudiado. */
export function untickTopics(key: string) {
  const ticks = read(), list = ticks[key]; if (!list) return;
  for (const t of list) if (typeof t === "object") run("UPDATE topics SET status=?, updated_at=? WHERE id=? AND status='studied'", t.prev, now(), t.id);
  delete ticks[key]; setSetting(KEY, JSON.stringify(ticks));
}

/** El ✓ recolocó el bloque (empieza a otra hora): la marca de deshacer le sigue. */
export function rekeyTicks(from: string, to: string) {
  const ticks = read(); if (!ticks[from]) return;
  ticks[to] = [...(ticks[to] ?? []), ...ticks[from]]; delete ticks[from]; setSetting(KEY, JSON.stringify(ticks));
}
