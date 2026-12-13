import webpush from "web-push";
import { all, run, now } from "./db";

let ready = false;
function init() {
  if (ready) return true;
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:uni@example.com", pub, priv);
  return (ready = true);
}
export const pushPublicKey = () => process.env.VAPID_PUBLIC_KEY ?? "";
export const pushDevices = () => all<{ endpoint: string; ua: string; created_at: string }>("SELECT endpoint,ua,created_at FROM push_subs").length;

export function saveSubscription(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, ua = "") {
  run("INSERT INTO push_subs(endpoint,p256dh,auth,ua,created_at) VALUES(?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh,auth=excluded.auth,ua=excluded.ua", sub.endpoint, sub.keys.p256dh, sub.keys.auth, ua.slice(0, 200), now());
}
export const removeSubscription = (endpoint: string) => run("DELETE FROM push_subs WHERE endpoint=?", endpoint);

/** Envía un push a todos los dispositivos registrados (el contenido va cifrado de extremo a extremo hacia el móvil). Devuelve cuántos recibieron. */
export async function sendPush(title: string, body: string, url = "/"): Promise<number> {
  if (process.env.NO_PUSH || !init()) return 0;
  let ok = 0;
  for (const s of all<{ endpoint: string; p256dh: string; auth: string }>("SELECT endpoint,p256dh,auth FROM push_subs")) {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title, body: body.slice(0, 220), url }), { TTL: 6 * 3600, urgency: "high" }); ok++; }
    catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) removeSubscription(s.endpoint); else console.error("[push]", e?.statusCode ?? e?.message); }
  }
  return ok;
}
