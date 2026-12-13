// Envía una notificación push a los dispositivos registrados. Uso: tsx --env-file=.env.local scripts/push.ts "Título" "Texto" [/ruta]
import { sendPush } from "@/lib/push";

(async () => {
  const [title, body, url = "/"] = process.argv.slice(2);
  if (!title) { console.error("Falta el título"); process.exit(1); }
  console.log("enviadas:", await sendPush(title, body ?? "", url));
})();
