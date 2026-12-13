/** Convierte en enlaces las direcciones que aparecen en un texto (p. ej. el test en claude.ai/artifact/…). */
export function AutoLink({ text }: { text: string }) {
  const parts = text.split(/((?:https?:\/\/)?claude\.ai\/artifact\/[A-Za-z0-9]+(?:#[A-Za-z0-9_-]+)?|https?:\/\/\S+)/g);
  return <>{parts.map((p, i) => (i % 2 ? <a key={i} href={p.startsWith("http") ? p : `https://${p}`} target="_blank" rel="noreferrer" style={{ color: "var(--accent)", textDecoration: "underline" }}>{p.includes("claude.ai/artifact") ? "abrir ↗" : p}</a> : p))}</>;
}
