import { syncAll } from "./lib/sync";
import { checkExamReminders, checkClassReminders, checkTaskReminders } from "./lib/reminders";
import { checkResume } from "./lib/pause";

// Tareas en segundo plano mientras el servidor esté en marcha.
const g = globalThis as any;
const min = Number(process.env.SYNC_INTERVAL_MIN ?? 30);
if (min > 0 && !g.__syncTimer) {
  g.__syncTimer = setInterval(() => syncAll().catch((e) => console.error("[sync]", (e as Error).message)), min * 60_000);
}
// Avisos de examen (3, 2 y 1 día antes): al arrancar y cada 15 minutos
if (!g.__reminderTimer) {
  const tick = () => { try { checkResume(); checkExamReminders(); } catch (e) { console.error("[reminders]", (e as Error).message); } };
  tick();
  g.__reminderTimer = setInterval(tick, 15 * 60_000);
}
// Avisos de clase (1 h, 30 min y 10 min antes): se comprueba cada minuto
if (!g.__classTimer) {
  const tick2 = () => { try { checkClassReminders(); checkTaskReminders(); } catch (e) { console.error("[clases]", (e as Error).message); } };
  tick2();
  g.__classTimer = setInterval(tick2, 60_000);
}
