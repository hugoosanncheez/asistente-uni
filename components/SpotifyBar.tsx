"use client";
import { useEffect, useState } from "react";

type State = { playing: boolean; track: string; artist: string; albumArt: string | null; progressMs: number; durationMs: number } | null;

// Iconos al estilo del reproductor de Spotify (triángulos/barras), no emojis.
const IconPrev = () => <svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor"><path d="M3.3 1a.7.7 0 0 1 .7.7v4.713l8.013-5.17A.7.7 0 0 1 13.1 1.6v12.8a.7.7 0 0 1-1.087.583L4 9.812V14.3a.7.7 0 0 1-1.4 0V1.7a.7.7 0 0 1 .7-.7z" /></svg>;
const IconNext = () => <svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor"><path d="M12.7 1a.7.7 0 0 0-.7.7v4.713L3.987 1.243A.7.7 0 0 0 2.9 1.6v12.8a.7.7 0 0 0 1.087.583L12 9.812V14.3a.7.7 0 0 0 1.4 0V1.7a.7.7 0 0 0-.7-.7z" /></svg>;
const IconPlay = () => <svg width="22" height="22" viewBox="0 0 16 16" fill="currentColor"><path d="M3 1.713a.7.7 0 0 1 1.05-.607l10.89 6.288a.7.7 0 0 1 0 1.212L4.05 14.894A.7.7 0 0 1 3 14.288z" /></svg>;
const IconPause = () => <svg width="22" height="22" viewBox="0 0 16 16" fill="currentColor"><path d="M3.4 1h2.2a.7.7 0 0 1 .7.7v12.6a.7.7 0 0 1-.7.7H3.4a.7.7 0 0 1-.7-.7V1.7a.7.7 0 0 1 .7-.7zm6.9 0h2.2a.7.7 0 0 1 .7.7v12.6a.7.7 0 0 1-.7.7h-2.2a.7.7 0 0 1-.7-.7V1.7a.7.7 0 0 1 .7-.7z" /></svg>;

/** Barra "ahora suena" bajo el bloque de estudio del Reloj; sondea cada 5 s y manda los controles a /api/spotify. */
export function SpotifyBar({ premium }: { premium: boolean }) {
  const [state, setState] = useState<State>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let dead = false;
    const poll = async () => {
      try {
        const r = await fetch("/api/spotify/state", { cache: "no-store" });
        const j = await r.json();
        if (!dead) setState(j.state ?? null);
      } catch { /* red caída: se reintenta en el siguiente ciclo */ }
    };
    poll();
    const t = setInterval(poll, 5000);
    return () => { dead = true; clearInterval(t); };
  }, []);

  const act = async (action: "play" | "pause" | "next" | "previous") => {
    setBusy(true); setError(null);
    try {
      const r = await fetch("/api/spotify/control", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
      const j = await r.json();
      if (!j.ok) setError(j.error ?? "No se pudo controlar Spotify");
      else if (state) setState({ ...state, playing: action === "play" ? true : action === "pause" ? false : state.playing });
    } catch { setError("No se pudo controlar Spotify"); }
    setBusy(false);
  };

  if (!state) return null;
  const pct = state.durationMs ? Math.min(100, (state.progressMs / state.durationMs) * 100) : 0;

  return (
    <div className="clk-spotify">
      <div className="row" style={{ gap: 12, alignItems: "center" }}>
        {state.albumArt && <img src={state.albumArt} alt="" className="clk-spotify-art" />}
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="clk-spotify-track">{state.track}</div>
          <div className="muted clk-spotify-artist">{state.artist}</div>
        </div>
        {premium && (
          <div className="row clk-spotify-ctrl">
            <button type="button" className="clk-spotify-btn" disabled={busy} onClick={() => act("previous")} aria-label="Anterior"><IconPrev /></button>
            <button type="button" className="clk-spotify-btn clk-spotify-play" disabled={busy} onClick={() => act(state.playing ? "pause" : "play")} aria-label={state.playing ? "Pausar" : "Reproducir"}>{state.playing ? <IconPause /> : <IconPlay />}</button>
            <button type="button" className="clk-spotify-btn" disabled={busy} onClick={() => act("next")} aria-label="Siguiente"><IconNext /></button>
          </div>
        )}
      </div>
      <div className="clk-spotify-bar"><div style={{ height: "100%", width: `${pct}%`, background: "var(--accent)", borderRadius: 2 }} /></div>
      {error && <div className="small" style={{ color: "var(--red)" }}>{error}</div>}
    </div>
  );
}
