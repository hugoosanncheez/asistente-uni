// Uso: node scripts/pdf-text.mjs archivo.pdf [maxPáginas]
import fs from "node:fs";
import { extractText, getDocumentProxy } from "unpdf";
const pdf = await getDocumentProxy(new Uint8Array(fs.readFileSync(process.argv[2])));
const { totalPages, text } = await extractText(pdf, { mergePages: false });
const n = Number(process.argv[3] ?? 3);
console.log(`[${totalPages} páginas]`);
text.slice(0, n).forEach((t, i) => console.log(`--- p.${i + 1} ---\n${t.slice(0, 3000)}`));
