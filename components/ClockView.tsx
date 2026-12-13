"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StudyMarkButtons } from "@/components/StudyMarkButtons";
import { AutoLink } from "@/components/AutoLink";
import { SpotifyBar } from "@/components/SpotifyBar";

export type ClockItem = { kind: "fixed" | "block"; start: string; end: string; label: string; startAlt?: string; color?: string; what?: string; why?: string; note?: string; mark?: "done" | "missed"; k?: string };

const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const p2 = (n: number) => String(n).padStart(2, "0");
const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const ymd = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

/** Reloj que avanza cada segundo; la lista de la derecha resalta el bloque en curso. Las marcas se guardan sin recargar. */
export function ClockView({ day, items, studyMinutes, spotify }: { day: string; items: ClockItem[]; studyMinutes: number; spotify: { premium: boolean } | null }) {
  const router = useRouter();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  // al cambiar de día (o cada 10 min) se piden los datos nuevos al servidor
  useEffect(() => { if (now && ymd(now) !== day) router.refresh(); }, [now, day, router]);
  useEffect(() => { const t = setInterval(() => router.refresh(), 10 * 60 * 1000); return () => clearInterval(t); }, [router]);

  const m = now ? now.getHours() * 60 + now.getMinutes() : -1;
  const blocks = items.filter((i) => i.kind === "block");
  const cur = blocks.find((b) => toMin(b.start) <= m && m < toMin(b.end));
  const next = blocks.find((b) => toMin(b.start) > m);
  const left = (t: string) => { const d = toMin(t) - m; return d >= 60 ? `${Math.floor(d / 60)} h ${d % 60} min` : `${d} min`; };

  return (
    <div className="clk">
      <Link href="/" className="clk-back" aria-label="Volver">←</Link>
      <div className="card clk-face">
        <div className="clk-time">{now ? `${p2(now.getHours())}:${p2(now.getMinutes())}` : "--:--"}<span>{now ? p2(now.getSeconds()) : "--"}</span></div>
        <div className="clk-date">{now ? `${DAYS[now.getDay()]}, ${now.getDate()} de ${MONTHS[now.getMonth()]}` : ""}</div>
        <div className="clk-now">
          {cur ? <><div className="muted small">Ahora toca · hasta las {cur.end} ({left(cur.end)})</div><b style={{ color: cur.color }}>{cur.label}</b><div>📖 {cur.what}</div></>
            : next ? <><div className="muted small">Siguiente bloque a las {next.start} (en {left(next.start)})</div><b style={{ color: next.color }}>{next.label}</b><div>📖 {next.what}</div></>
            : <div className="muted">{blocks.length ? "Has terminado el estudio de hoy. 🎉" : "Hoy no hay estudio planificado."}</div>}
        </div>
        {spotify && <SpotifyBar premium={spotify.premium} />}
      </div>

      <div className="card clk-list">
        <div className="row between"><h2 style={{ margin: 0 }}>Hoy, hora a hora</h2><span className="muted small">{studyMinutes ? `${Math.floor(studyMinutes / 60)} h${studyMinutes % 60 ? ` ${studyMinutes % 60} min` : ""} de estudio` : ""}</span></div>
        {items.map((it, i) => {
          const live = m >= 0 && toMin(it.start) <= m && m < toMin(it.end), past = m >= toMin(it.end);
          return it.kind === "fixed" ? (
            <div key={i} className={`clk-row fixed${live ? " live" : ""}`} style={{ opacity: past ? 0.5 : 1 }}><span className="clk-h">{it.start}–{it.end}</span><span className="small muted">{it.label}</span></div>
          ) : (
            <div key={i} className={`clk-row${live ? " live" : ""}`} style={{ opacity: past && !it.mark ? 0.75 : 1, borderLeftColor: it.color }}>
              <span className="clk-h">{it.startAlt ? `${it.start} o ${it.startAlt}` : it.start}–{it.end}</span>
              <div className="grow" style={{ opacity: it.mark === "missed" ? 0.6 : 1 }}>
                <b style={{ color: it.color }}>{it.label}</b>{live && <span className="pill" style={{ marginLeft: 6 }}>⏱️ ahora</span>}
                <div style={{ textDecoration: it.mark === "missed" ? "line-through" : undefined }}>📖 {it.what}</div>
                {it.note && <div className="small">↪︎ {it.note}</div>}
                {it.why && /claude\.ai\/artifact|https?:\/\//.test(it.why) && <div className="small muted"><AutoLink text={it.why} /></div>}
              </div>
              <StudyMarkButtons key={`${it.k}-${it.mark ?? ""}`} k={it.k!} mark={it.mark} what={it.what} />
            </div>);
        })}
        {!items.length && <p className="muted">Nada planificado hoy.</p>}
      </div>
    </div>
  );
}
