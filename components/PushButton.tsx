"use client";
import { useEffect, useState } from "react";
import { savePushSub, dropPushSub, testPush } from "@/app/actions";

const b64 = (s: string) => { const p = "=".repeat((4 - (s.length % 4)) % 4), r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };

export function PushButton({ publicKey, devices }: { publicKey: string; devices: number }) {
  const [state, setState] = useState<"checking" | "unsupported" | "ios-install" | "off" | "on" | "denied">("checking");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    (async () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = (navigator as any).standalone === true || matchMedia("(display-mode: standalone)").matches;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !window.isSecureContext) return setState(ios && !standalone ? "ios-install" : "unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.getRegistration(); const sub = await reg?.pushManager.getSubscription();
      setState(sub && Notification.permission === "granted" ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);
  async function enable() {
    try {
      const perm = await Notification.requestPermission(); if (perm !== "granted") return setState("denied");
      const reg = await navigator.serviceWorker.register("/sw.js"); await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey) });
      await savePushSub(JSON.stringify(sub), navigator.userAgent); setState("on"); setMsg("Activadas. Pulsa «Probar» para ver una.");
    } catch (e) { setMsg("No se pudo activar: " + (e as Error).message); }
  }
  async function disable() {
    const reg = await navigator.serviceWorker.getRegistration(); const sub = await reg?.pushManager.getSubscription();
    if (sub) { await dropPushSub(sub.endpoint); await sub.unsubscribe(); } setState("off"); setMsg("Desactivadas en este dispositivo.");
  }
  return (
    <div className="form">
      {state === "ios-install" && <p className="small warn">En iPhone, primero instala la app: <b>Safari → Compartir → «Añadir a pantalla de inicio»</b>, ábrela desde ese icono y vuelve aquí.</p>}
      {state === "unsupported" && <p className="small warn">Este navegador no admite notificaciones push, o la web no está en HTTPS (hace falta la dirección segura de Tailscale).</p>}
      {state === "denied" && <p className="small warn">Las notificaciones están bloqueadas para esta app. Actívalas en Ajustes del iPhone → Notificaciones → Asistente UNI.</p>}
      <div className="row">
        {state === "off" && <button type="button" className="btn" onClick={enable}>🔔 Activar en este dispositivo</button>}
        {state === "on" && <><span className="pill green">🟢 Activadas aquí</span><button type="button" className="btn ghost sm" onClick={() => testPush().then((n) => setMsg(n ? "Enviada: mira tu pantalla." : "No hay dispositivos registrados."))}>Probar</button><button type="button" className="btn ghost sm" onClick={disable}>Desactivar</button></>}
        <span className="muted small">{devices} dispositivo(s) registrado(s)</span>
      </div>
      {msg && <div className="small">{msg}</div>}
    </div>
  );
}
