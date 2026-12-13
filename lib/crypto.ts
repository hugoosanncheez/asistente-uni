import crypto from "node:crypto";

const key = () => {
  const k = process.env.ENCRYPTION_KEY;
  if (!k) throw new Error("Falta ENCRYPTION_KEY en .env.local (ejecuta: node scripts/setup.mjs)");
  const b = Buffer.from(k, "base64");
  if (b.length !== 32) throw new Error("ENCRYPTION_KEY debe ser de 32 bytes en base64");
  return b;
};

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

export function decrypt(blob: string): string {
  const [v, iv, tag, enc] = blob.split(".");
  if (v !== "v1") throw new Error("Formato cifrado desconocido");
  const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(enc, "base64")), d.final()]).toString("utf8");
}

export function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 64, { N: 16384 });
  return `scrypt.${salt.toString("base64")}.${h.toString("base64")}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [, s, h] = stored.split(".");
  const calc = crypto.scryptSync(pw, Buffer.from(s, "base64"), 64, { N: 16384 });
  return crypto.timingSafeEqual(calc, Buffer.from(h, "base64"));
}

const secret = () => {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 32) throw new Error("Falta APP_SECRET (>=32 chars) en .env.local");
  return s;
};

export function sign(payload: string): string {
  const mac = crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
  return `${payload}.${mac}`;
}

export function unsign(token: string): string | null {
  const i = token.lastIndexOf(".");
  if (i < 0) return null;
  const payload = token.slice(0, i);
  const expected = sign(payload);
  const a = Buffer.from(token), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? payload : null;
}

export const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 32);
