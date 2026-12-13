export const TERMS: Record<number, string> = { 1: "1.er cuatrimestre", 2: "2.º cuatrimestre" };
/** Cuatrimestre según la fecha de una clase: ago–ene (antes del 20) = 1, resto = 2 */
export const termOf = (date: string) => { const m = +date.slice(5, 7), d = +date.slice(8, 10); return m >= 8 || (m === 1 && d < 20) ? 1 : 2; };
export const TZ = "Europe/Madrid";
export const MONTHS = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
export const DAYS = ["domingo","lunes","martes","miércoles","jueves","viernes","sábado"];

const p2 = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const today = () => ymd(new Date());
export const parseYmd = (s: string) => { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (s: string, n: number) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
export const daysUntil = (s: string, from = today()) => Math.round((parseYmd(s).getTime() - parseYmd(from).getTime()) / 86400000);
export const mondayOf = (s: string) => { const d = parseYmd(s); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return ymd(d); };
export const timeOf = (s?: string | null) => (s && s.length >= 16 ? s.slice(11, 16) : null);

export function fmtDate(s?: string | null, withYear = false) {
  if (!s) return "Sin fecha";
  const d = parseYmd(s);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${withYear ? " " + d.getFullYear() : ""}`;
}
export function fmtLong(s: string) { const d = parseYmd(s); return `${DAYS[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]}`; }
export function fmtWhen(s?: string | null) { if (!s) return "Sin fecha"; const t = timeOf(s); return fmtDate(s) + (t && t !== "00:00" ? ` · ${t}` : ""); }

export function relDays(n: number) {
  if (n < 0) return `hace ${-n} d`;
  if (n === 0) return "hoy";
  if (n === 1) return "mañana";
  return `en ${n} días`;
}

/** Urgencia: rojo <=1 día, naranja <=3, amarillo <=7 */
export function urgency(n: number): "red" | "orange" | "yellow" | "gray" {
  if (n <= 1) return "red"; if (n <= 3) return "orange"; if (n <= 7) return "yellow"; return "gray";
}

/** Convierte un instante UTC a "YYYY-MM-DDTHH:mm" hora de Madrid */
export function utcToLocal(d: Date) {
  const f = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d);
  return f.replace(" ", "T");
}

/** Detecta fechas en español: "20 de noviembre", "20/11", "20/11/2026". Resuelve el año respecto a hoy. */
export function findDates(text: string, ref = today()): string[] {
  const out: string[] = [];
  const refD = parseYmd(ref);
  const resolve = (d: number, m: number, y?: number) => {
    let year = y ?? refD.getFullYear();
    if (year < 100) year += 2000;
    let s = `${year}-${p2(m)}-${p2(d)}`;
    if (y === undefined && daysUntil(s, ref) < -60) s = `${year + 1}-${p2(m)}-${p2(d)}`;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) out.push(s);
  };
  for (const m of text.matchAll(/(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+(?:de|del)\s+(\d{4}))?/gi)) {
    const mi = MONTHS.indexOf(m[2].toLowerCase().replace("setiembre", "septiembre")) + 1;
    resolve(+m[1], mi, m[3] ? +m[3] : undefined);
  }
  for (const m of text.matchAll(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/g)) resolve(+m[1], +m[2], m[3] ? +m[3] : undefined);
  return [...new Set(out)];
}
