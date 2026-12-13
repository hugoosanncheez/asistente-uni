"use client";
/** Recarga la página entera (útil en el iPhone como app, donde no hay botón de recargar del navegador) */
export function ReloadButton() {
  return <button className="btn ghost sm reload-btn" onClick={() => window.location.reload()} title="Recargar" aria-label="Recargar la página">⟳</button>;
}
