// Genera las claves VAPID (identifican a tu servidor ante Apple/Google para enviar push) y las añade a .env.local. Una sola vez.
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import webpush from "web-push";
const f = ".env.local", cur = existsSync(f) ? readFileSync(f, "utf8") : "";
if (/^VAPID_PUBLIC_KEY=.+/m.test(cur)) { console.log("Las claves VAPID ya existen."); process.exit(0); }
const k = webpush.generateVAPIDKeys();
appendFileSync(f, `\nVAPID_PUBLIC_KEY=${k.publicKey}\nVAPID_PRIVATE_KEY=${k.privateKey}\nVAPID_SUBJECT=mailto:uni@example.com\n`, { mode: 0o600 });
console.log("Claves VAPID creadas en .env.local");
