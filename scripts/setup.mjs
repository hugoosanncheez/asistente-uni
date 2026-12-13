import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
if (existsSync(".env.local")) { console.log(".env.local ya existe; no se sobrescribe."); process.exit(0); }
writeFileSync(".env.local", `APP_SECRET=${randomBytes(48).toString("base64url")}
ENCRYPTION_KEY=${randomBytes(32).toString("base64")}
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=claude-sonnet-5-5
SYNC_INTERVAL_MIN=30
`, { mode: 0o600 });
console.log("Creado .env.local con claves aleatorias. Añade ANTHROPIC_API_KEY para activar la IA.");
