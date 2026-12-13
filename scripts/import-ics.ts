// Uso: npx tsx scripts/import-ics.ts schedule|calendar archivo.ics [...]
import fs from "node:fs";
import path from "node:path";
import { importIcs } from "@/lib/ingest";
const [mode, ...files] = process.argv.slice(2);
for (const f of files) console.log(path.basename(f), importIcs(fs.readFileSync(f, "utf8"), mode as "schedule" | "calendar", `ics:${path.basename(f)}`));
