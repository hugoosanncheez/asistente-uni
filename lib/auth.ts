import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSetting, setSetting } from "./db";
import { hashPassword, verifyPassword, sign, unsign } from "./crypto";

const COOKIE = "uni_session";
const MAX_AGE = 60 * 60 * 24 * 14;

export const hasPassword = () => !!getSetting("app_password");
/** Acceso sin contraseña (solo recomendable con el servidor limitado a este Mac: 127.0.0.1) */
// Solo vale para peticiones hechas desde este Mac: desde el móvil (túnel/servidor) siempre se pide contraseña.
export async function isLocalRequest(): Promise<boolean> {
  const h = await headers();
  if (h.get("cf-connecting-ip") || h.get("x-real-ip")) return false;
  const loop = /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/;
  const xff = (h.get("x-forwarded-for") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (xff.some((ip) => !loop.test(ip))) return false;
  const host = (h.get("host") ?? "").toLowerCase();
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host);
}
export const authDisabled = async () => getSetting("auth_disabled") === "1" && (await isLocalRequest());

export async function startSession() {
  const exp = Date.now() + MAX_AGE * 1000;
  (await cookies()).set(COOKIE, sign(`s.${exp}`), {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: MAX_AGE,
  });
}

export async function endSession() { (await cookies()).delete(COOKIE); }

export async function isAuthed(): Promise<boolean> {
  if (await authDisabled()) return true;
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return false;
  const p = unsign(t);
  return !!p && Number(p.split(".")[1]) > Date.now();
}

export async function requireAuth() {
  if (await authDisabled()) return;
  if (!hasPassword()) redirect("/login");
  if (!(await isAuthed())) redirect("/login");
}

export function setAppPassword(pw: string) { setSetting("app_password", hashPassword(pw)); }

// Limitador sencillo de intentos de login (en memoria)
const attempts = new Map<string, { n: number; until: number }>();
export function checkPassword(pw: string): { ok: boolean; wait?: number } {
  const a = attempts.get("login") ?? { n: 0, until: 0 };
  if (a.until > Date.now()) return { ok: false, wait: Math.ceil((a.until - Date.now()) / 1000) };
  const ok = verifyPassword(pw, getSetting("app_password") ?? "scrypt.AA==.AA==");
  if (ok) { attempts.delete("login"); return { ok }; }
  a.n++; if (a.n >= 5) { a.until = Date.now() + 60_000 * Math.min(a.n - 4, 15); }
  attempts.set("login", a);
  return { ok: false };
}
